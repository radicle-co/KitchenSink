/**
 * `RecipeImportItemsDal` (ADR-0072 §2, §3, §8) — the SQL truth behind a bulk import's ITEMS: one row per recipe the client
 * sent, its stage, the unit it paid, the parse job it holds, the recipe it saved, and what the cook said about it.
 *
 * @pattern Repository over the shared Drizzle client. The rules that make `advance` safe to repeat live in the SQL:
 *
 *  1. **A request is all or nothing.** `upsertItems` locks the import's header, decides every item first
 *     (`decideItemUpsert`) and writes only if none is refused, so one locked item rolls the whole chunk back by never
 *     starting it. The header lock also serialises two chunks inserting the same new ordinal.
 *  2. **Paying is `SELECT … FOR UPDATE` of the unpaid items, THEN the allowance lock, THEN a mark of exactly the admitted
 *     items.** Two concurrent calls cannot pay one item twice (the second waits on the row, then re-reads it as paid), and the
 *     units spent are the units marked. A REFUSED recipe (no ingredient line or no step, `refusal`) is never charged, parsed or
 *     saved: the refusal is a stored fact set when the item is written, and every query that moves an item forward leaves it out.
 *  3. **Each step is a compare-and-swap on the state it leaves** (`attachJob` on the generation, `snapshot` on `parsing`,
 *     `claimSave` on `matched` and `saved_at IS NULL`): zero rows IS "someone else did it", and a repeated step writes nothing.
 *  4. **The save claim joins the recipe's own transaction** (`claimSave(tx, …)`), so the claim and the recipe commit or vanish
 *     together and a second save finds zero rows.
 *  5. **`saved_at` and `allowance_spent_at` are facts of their own**; nothing here infers either from `recipe_id` or
 *     `parse_job_id`.
 */
import { and, asc, eq, gt, inArray, isNotNull, isNull, notInArray, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { isDeepStrictEqual } from 'node:util';

import { ImportAllowanceDal } from '../../common/dal/importAllowance.dal.js';
import type { PrincipalKind } from '../../common/containmentPolicy.js';
import type { RecipeDrizzle } from '../../database/client.js';
import {
    IMPORT_REFUSALS,
    IMPORT_STAGES,
    IMPORT_VISIBILITIES,
    recipeImportItems,
    recipeImportLines,
    recipeImports,
    type ImportItemChannel,
    type ImportStage,
    type RecipeImportItemRow,
} from '../../database/schema/recipeImports.js';
import type { RecipeTx } from '../../database/unitOfWork.js';
import type { ImportRecipe, ImportStatement, PasteEvidence } from '../../recipes/import.schema.js';
import { ITEM_REVIEWS, type ItemReview } from '../domain/importBindingPolicy.js';
import { decideItemUpsert, type ItemUpsertDecision } from '../domain/importItemUpsert.js';
import { IMPORT_MAX_UNPAID_BYTES } from '../domain/importLimits.js';
import {
    COOK_DEPENDENT_HOLD_REASONS,
    HOLD_REASONS,
    isHeldUnreadable,
    type HoldReason,
    type ImportHold,
} from '../domain/importHold.js';
import { importRefusalOf, type ImportRefusal } from '../domain/importRefusal.js';
import type { ImportFileFacts } from '../domain/importSaveGap.js';
import { columnsOfStatement } from '../domain/importStatement.js';
import { BUMP_DECISION_REV } from './decisionRev.js';
import { lockImportHeader } from './importLocks.js';
import { ImportItemAlreadyClaimedError, ImportItemChangedError } from './recipeImportItems.errors.js';
import { touchImport, type ImportVisibility } from './recipeImports.dal.js';
import type { NewImportLine } from './recipeImportLines.dal.js';

/** One item as the DAL returns it, with its stage, review mark and visibility narrowed to the CHECK vocabularies. */
export type ImportItem = Omit<
    RecipeImportItemRow,
    'payloadBytes' | 'stage' | 'review' | 'visibility' | 'refusal' | 'heldReason'
> & {
    readonly stage: ImportStage;
    readonly review: ItemReview;
    readonly visibility: ImportVisibility | null;
    /** Why the import refuses the recipe, or `null` (set when the item is written). */
    readonly refusal: ImportRefusal | null;
    /** Why the save held the item, or `null` (never held, or held before reasons were recorded). */
    readonly heldReason: HoldReason | null;
};

/** One item of a request. */
export interface UpsertItemInput {
    readonly ordinal: number;
    readonly recipe: ImportRecipe;
    /** ABSENT keeps what the item holds; PRESENT replaces it. */
    readonly statement?: ImportStatement;
    readonly visibility?: ImportVisibility;
    /** The pasted page's facts. Taken with the recipe it belongs to, "none" included; refused on a bulk item. */
    readonly evidence?: PasteEvidence;
}

/** What a request answers. */
export type UpsertOutcome =
    | { readonly kind: 'ok' }
    | { readonly kind: 'locked'; readonly ordinal: number; readonly stage: 'parsing' | 'matched' }
    | { readonly kind: 'saved'; readonly ordinal: number }
    /** A held item was created on another channel than the one this create names; nothing was written. */
    | { readonly kind: 'otherChannel' }
    /** A bulk item was sent with a page's facts; nothing was written. */
    | { readonly kind: 'evidenceOnBulk'; readonly ordinal: number }
    /** The request would take the cook over {@link IMPORT_MAX_UNPAID_BYTES} of unpaid recipes; NOTHING of it was written. */
    | { readonly kind: 'storageFull' };

/** What the cook says about one item. `undefined` keeps, a value replaces; `visibility: null` clears the recipe's own choice. */
export interface ChoicesPatch {
    readonly statement?: ImportStatement;
    readonly visibility?: ImportVisibility | null;
    /** The cuisine the save uses, replacing the file's (ADR-0072 §3 as amended 2026-11-11). */
    readonly cuisine?: string;
    /** The servings the save uses, replacing the file's. */
    readonly servings?: number;
    /** The prep minutes the save uses, replacing the file's. */
    readonly prepTimeMinutes?: number;
    /** The cook minutes the save uses, replacing the file's. */
    readonly cookTimeMinutes?: number;
}

/** What the save needs, as the payload states it, read in SQL so the item list needs no document. */
interface ItemSaveFacts {
    readonly file: ImportFileFacts;
    readonly ingredientLineCount: number;
    readonly stepCount: number;
}

/** One item of the list: no payload, and what the save needs read out of it. */
export type ListedImportItem = ImportItem & { readonly saveFacts: ItemSaveFacts };

/** What paying answers. */
export type PayOutcome =
    /** These items spent a unit. (Fewer than asked when the day's room ran short; the rest waits.) */
    | { readonly kind: 'paid'; readonly ordinals: readonly number[] }
    /** Nothing was unpaid. */
    | { readonly kind: 'nothing' }
    /** The allowance is spent: nothing was paid, and more room opens at `resetsAt`. */
    | { readonly kind: 'refused'; readonly resetsAt: Date };

/**
 * The item row, narrowed. A value the CHECK should have kept out is a defect and is thrown. `payloadBytes` is the cap's
 * measure, not part of an item: a full row passes it in, and it is dropped here so no caller carries it on.
 */
function toItem(
    input: Omit<RecipeImportItemRow, 'payloadBytes'> & { readonly payloadBytes?: RecipeImportItemRow['payloadBytes'] },
): ImportItem {
    const { payloadBytes: _measure, ...row } = input;
    const stage = IMPORT_STAGES.find((value) => value === row.stage);
    const review = ITEM_REVIEWS.find((value) => value === row.review);
    const visibility = row.visibility === null ? null : IMPORT_VISIBILITIES.find((value) => value === row.visibility);
    const refusal = row.refusal === null ? null : IMPORT_REFUSALS.find((value) => value === row.refusal);
    const heldReason = row.heldReason === null ? null : HOLD_REASONS.find((value) => value === row.heldReason);

    if (
        stage === undefined ||
        review === undefined ||
        visibility === undefined ||
        refusal === undefined ||
        heldReason === undefined
    ) {
        throw new Error(
            `recipe_import_items ${row.importId}/${String(row.ordinal)} holds a value this build does not know`,
        );
    }

    return { ...row, stage, review, visibility, refusal, heldReason };
}

/** An item read for a list, which selects neither the payload nor the page's facts. Pure. */
function toListedItem(row: Omit<RecipeImportItemRow, 'payload' | 'evidence' | 'payloadBytes'>): ImportItem {
    return toItem({ ...row, payload: null, evidence: null });
}

/** The columns a request's statement, when it has one, writes. Pure. */
function statementPatch(statement: ImportStatement | undefined) {
    if (statement === undefined) {
        return {};
    }

    const columns = columnsOfStatement(statement);

    return {
        statementKind: columns.statementKind,
        citation: columns.citation,
        sourceKind: columns.sourceKind,
        // The wording belongs to the statement it was shown beside: a statement without one drops the held one.
        statementWordingVersion: statement.wording?.version ?? null,
        statementWordingLocale: statement.wording?.locale ?? null,
    };
}

/**
 * The item columns a cook's choices write: ONLY the ones the entry names, each replacing what the item holds. The ONE list of
 * what a choice can change, used by the upload (statement and visibility) and the wizard (all of them). Pure.
 */
function choicesColumnsOf(entry: ChoicesPatch) {
    return {
        ...statementPatch(entry.statement),
        ...(entry.visibility === undefined ? {} : { visibility: entry.visibility }),
        ...(entry.cuisine === undefined ? {} : { cuisine: entry.cuisine }),
        ...(entry.servings === undefined ? {} : { servings: entry.servings }),
        ...(entry.prepTimeMinutes === undefined ? {} : { prepTimeMinutes: entry.prepTimeMinutes }),
        ...(entry.cookTimeMinutes === undefined ? {} : { cookTimeMinutes: entry.cookTimeMinutes }),
    };
}

/**
 * What a reopened item drops: it is `received` again, with no match, no parse job and NO PAID UNIT (`decideItemUpsert`'s `reopen`).
 * Every reopen is a new parse against the shared LLM ceiling, so it pays a unit again at the next `advance`: one unit must not buy
 * unlimited re-parses of a recipe the cook keeps replacing.
 */
const REOPENED = { stage: 'received', matchedAt: null, parseJobId: null, allowanceSpentAt: null } as const;

/**
 * The ingredient-line count a payload holds, in SQL. The ONE statement of it: the item list counts with it. Takes the payload
 * column so a query that aliases the table can use it.
 */
const lineCountOf = (payload: SQLWrapper): SQL<number> =>
    sql<number>`jsonb_array_length(COALESCE(${payload} -> 'ingredientLines', '[]'::jsonb))`;

/** An integer a payload states, read in SQL: `NULL` when it states none (the contract admitted it as an int4). */
const payloadInt = (key: string) => sql<number | null>`(${recipeImportItems.payload} ->> ${key})::int`;

/** The request would take the cook over the unpaid-byte cap: thrown inside the transaction to roll it back, caught by `upsertItems`. */
class StorageFullError extends Error {
    public constructor() {
        super('the unpaid-byte cap is full');
        Object.setPrototypeOf(this, StorageFullError.prototype);
    }
}

/** Whether `error` is the cap refusal `upsertItems` turns into `storageFull`. Pure. */
function isStorageFullError(error: unknown): error is StorageFullError {
    return error instanceof StorageFullError;
}

/**
 * Whether a decision writes a payload, so it can add stored bytes. Exhaustive: a new decision kind is a compile error here.
 *
 * @param decision - The decision for one item. @returns Pure.
 */
function addsPayloadBytes(decision: ItemUpsertDecision): boolean {
    switch (decision.kind) {
        case 'insert':
        case 'replace':
        case 'reopen':
            return true;
        case 'keep':
        case 'locked':
        case 'saved':
            return false;
    }
}

/** The answer for the first item a request may not write, or `undefined`. Pure. */
function firstRefusal(
    decisions: readonly { readonly input: UpsertItemInput; readonly decision: ItemUpsertDecision }[],
): UpsertOutcome | undefined {
    for (const { input, decision } of decisions) {
        if (decision.kind === 'locked') {
            return { kind: 'locked', ordinal: input.ordinal, stage: decision.stage };
        }

        if (decision.kind === 'saved') {
            return { kind: 'saved', ordinal: input.ordinal };
        }
    }

    return undefined;
}

export class RecipeImportItemsDal {
    public constructor(
        private readonly db: RecipeDrizzle,
        private readonly allowance: ImportAllowanceDal,
        /** The unpaid bytes one cook may hold; a parameter so a real-database test can use a small one. */
        private readonly unpaidByteCap: number = IMPORT_MAX_UNPAID_BYTES,
    ) {}

    /**
     * Insert, keep, replace or refuse every item of a request, all or nothing.
     *
     * @param importId - The import (already known to be the caller's).
     * @param inputs - The items, with distinct ordinals.
     * @param channel - The channel a CREATE names; a later request for items names none. Written on insert only.
     * @param db - The transaction to join, as a savepoint; the base client by default.
     * @returns `ok`, `otherChannel`, or the first item that is locked or saved, or `storageFull`, with NOTHING of the
     *   request written.
     * @sideEffect Locks the header, then the cook's allowance lock when the request adds bytes; writes items and the activity clock.
     */
    public async upsertItems(
        importId: string,
        inputs: readonly UpsertItemInput[],
        channel?: ImportItemChannel,
        db: Pick<RecipeDrizzle, 'transaction'> = this.db,
    ): Promise<UpsertOutcome> {
        try {
            return await this.upsertWithin(importId, inputs, channel, db);
        } catch (error) {
            if (isStorageFullError(error)) {
                return { kind: 'storageFull' };
            }

            throw error;
        }
    }

    /** {@link upsertItems}'s transaction. A request that takes the cook over the unpaid-byte cap rolls it back. */
    private async upsertWithin(
        importId: string,
        inputs: readonly UpsertItemInput[],
        channel: ImportItemChannel | undefined,
        db: Pick<RecipeDrizzle, 'transaction'>,
    ): Promise<UpsertOutcome> {
        return db.transaction(async (tx): Promise<UpsertOutcome> => {
            // Serialises two chunks that name one new ordinal; the PK would otherwise answer the second with a 23505.
            await lockImportHeader(tx, importId);

            const held = await tx
                .select()
                .from(recipeImportItems)
                .where(
                    and(
                        eq(recipeImportItems.importId, importId),
                        inArray(
                            recipeImportItems.ordinal,
                            inputs.map((input) => input.ordinal),
                        ),
                    ),
                )
                .for('update');

            // Before the per-item answers: the other channel is a different create, whatever stage its item reached.
            if (channel !== undefined && held.some((row) => row.channel !== channel)) {
                return { kind: 'otherChannel' };
            }

            const byOrdinal = new Map(held.map((row) => [row.ordinal, toItem(row)] as const));
            // Before the per-item answers too: a page's facts on a bulk item are refused whatever the decision would be.
            const onBulk = inputs.find(
                (input) =>
                    input.evidence !== undefined &&
                    (byOrdinal.get(input.ordinal)?.channel ?? channel ?? 'bulk') !== 'paste',
            );

            if (onBulk !== undefined) {
                return { kind: 'evidenceOnBulk', ordinal: onBulk.ordinal };
            }

            const decisions = inputs.map((input) => {
                const existing = byOrdinal.get(input.ordinal);

                return {
                    input,
                    decision: decideItemUpsert({
                        existing:
                            existing === undefined
                                ? undefined
                                : {
                                      stage: existing.stage,
                                      payload: existing.payload,
                                      heldUnreadable: isHeldUnreadable(existing),
                                  },
                        recipe: input.recipe,
                    }),
                };
            });

            const refused = firstRefusal(decisions);

            if (refused !== undefined) {
                return refused;
            }

            // ⛔ Bound what a cook may leave UNPAID (the routes are public). Under the cook's allowance lock, so two chunks in two
            // imports cannot both pass the cap; taken after the header and the item rows, the order `payUnpaid` takes them in.
            // The size is read in SQL AFTER the writes below, so one measure (the stored text) is used for both sides.
            const addsBytes = decisions.some(({ decision }) => addsPayloadBytes(decision));
            const cook = addsBytes ? await this.lockCook(tx, importId) : undefined;
            const unpaidBefore = cook === undefined ? 0 : await this.measureUnpaid(tx, cook);

            for (const { input, decision } of decisions) {
                await this.writeDecision(tx, importId, input, decision, byOrdinal.get(input.ordinal), channel);
            }

            // A request that SHRINKS or keeps what the cook holds is never refused, so a cook over the cap can still fix an item.
            if (cook !== undefined) {
                const unpaidAfter = await this.measureUnpaid(tx, cook);

                if (unpaidAfter > this.unpaidByteCap && unpaidAfter > unpaidBefore) {
                    // Our own error, not `tx.rollback()`: only THIS refusal is `storageFull`, and any other failure rethrows.
                    throw new StorageFullError();
                }
            }

            await touchImport(tx, importId);

            return { kind: 'ok' };
        });
    }

    /** Write what was decided for one item. @sideEffect Writes the item, and drops a reopened item's lines. */
    private async writeDecision(
        tx: RecipeTx,
        importId: string,
        input: UpsertItemInput,
        decision: ItemUpsertDecision,
        held: ImportItem | undefined,
        channel: ImportItemChannel | undefined,
    ): Promise<void> {
        const patch = choicesColumnsOf(input);

        if (decision.kind === 'insert') {
            await tx.insert(recipeImportItems).values({
                importId,
                ordinal: input.ordinal,
                channel: channel ?? 'bulk',
                title: input.recipe.title,
                payload: input.recipe,
                evidence: input.evidence ?? null,
                refusal: importRefusalOf({
                    ingredientLineCount: input.recipe.ingredientLines.length,
                    stepCount: input.recipe.steps.length,
                }),
                ...patch,
            });

            return;
        }

        if (decision.kind === 'replace' || decision.kind === 'reopen') {
            if (decision.kind === 'reopen') {
                // The snapshot was made from the recipe being replaced: it goes, and the new recipe is parsed again.
                await tx
                    .delete(recipeImportLines)
                    .where(and(eq(recipeImportLines.importId, importId), eq(recipeImportLines.ordinal, input.ordinal)));
            }

            await tx
                .update(recipeImportItems)
                .set({
                    title: input.recipe.title,
                    payload: input.recipe,
                    evidence: input.evidence ?? null,
                    statementWordingVersion: null,
                    statementWordingLocale: null,
                    // A fixed recipe clears the refusal; an emptied one sets it (a `received` item that already paid keeps its unit: no job was made from the old text).
                    refusal: importRefusalOf({
                        ingredientLineCount: input.recipe.ingredientLines.length,
                        stepCount: input.recipe.steps.length,
                    }),
                    ...patch,
                    ...BUMP_DECISION_REV,
                    // A new recipe needs a new parse job. The job id is derived from the generation, and a paid item
                    // can hold a job created just before a crash and never attached, made from the OLD text.
                    parseGeneration: sql`${recipeImportItems.parseGeneration} + 1`,
                    // A reopened item starts again from `received`: no match, no job, and its unit is spent again by the next advance.
                    ...(decision.kind === 'reopen' ? REOPENED : {}),
                    updatedAt: sql`now()`,
                })
                .where(and(eq(recipeImportItems.importId, importId), eq(recipeImportItems.ordinal, input.ordinal)));

            return;
        }

        if (Object.keys(patch).length > 0 && !isNoopPatch(held, patch)) {
            await tx
                .update(recipeImportItems)
                .set({ ...patch, ...BUMP_DECISION_REV, updatedAt: sql`now()` })
                .where(and(eq(recipeImportItems.importId, importId), eq(recipeImportItems.ordinal, input.ordinal)));
        }
    }

    /**
     * Take the cook's allowance lock (the ONE per-user lock the import's money-like limits share).
     *
     * @returns The cook (the import's owner). @sideEffect Takes a transaction-scoped advisory lock.
     */
    private async lockCook(tx: RecipeTx, importId: string): Promise<string> {
        const [header] = await tx
            .select({ userId: recipeImports.userId })
            .from(recipeImports)
            .where(eq(recipeImports.id, importId));

        if (header === undefined) {
            // The header is locked by this transaction, so a missing one is a caller defect, not a state to answer.
            throw new Error(`import ${importId} vanished under its own header lock`);
        }

        await this.allowance.lockUser(tx, header.userId);

        return header.userId;
    }

    /**
     * The stored size of every recipe the cook holds that has not spent an allowance unit, across ALL their imports, and
     * of its page's facts. Refused recipes count (they are stored). The recipe's measure is the generated `payload_bytes`
     * (0089: `octet_length` of the stored JSON text), so no payload is serialised per measure.
     *
     * @sideEffect Reads.
     */
    private async measureUnpaid(tx: RecipeTx, userId: string): Promise<number> {
        const result = await tx.execute<{ bytes: string }>(sql`
            SELECT (COALESCE(sum(i.payload_bytes), 0) + COALESCE(sum(pg_column_size(i.evidence)), 0))::text AS bytes
              FROM recipe_import_items i
              JOIN recipe_imports h ON h.id = i.import_id
             WHERE h.user_id = ${userId}
               AND i.allowance_spent_at IS NULL
        `);

        return Number(result.rows[0]?.bytes ?? 0);
    }

    /** One item, payload included, or `undefined`. @sideEffect Reads. */
    public async findItem(importId: string, ordinal: number): Promise<ImportItem | undefined> {
        const [row] = await this.db
            .select()
            .from(recipeImportItems)
            .where(and(eq(recipeImportItems.importId, importId), eq(recipeImportItems.ordinal, ordinal)));

        return row === undefined ? undefined : toItem(row);
    }

    /**
     * A page of items by ordinal, WITHOUT their payloads (the list shows a title, not a document).
     *
     * @param after - Items with an ordinal greater than this; omit for the first page.
     * @sideEffect Reads.
     */
    public async findPage(importId: string, after: number | undefined, limit: number): Promise<ListedImportItem[]> {
        const rows = await this.db
            .select({
                ...itemColumnsWithoutPayload(),
                // The offer is judged from it; it is bounded, unlike the payload.
                evidence: recipeImportItems.evidence,
                fileCuisine: sql<string | null>`${recipeImportItems.payload} ->> 'cuisine'`,
                fileServings: payloadInt('servings'),
                filePrepTimeMinutes: payloadInt('prepTimeMinutes'),
                fileCookTimeMinutes: payloadInt('cookTimeMinutes'),
                fileTotalTimeMinutes: payloadInt('totalTimeMinutes'),
                ingredientLineCount: lineCountOf(recipeImportItems.payload).mapWith(Number),
                stepCount:
                    sql<number>`jsonb_array_length(COALESCE(${recipeImportItems.payload} -> 'steps', '[]'::jsonb))`.mapWith(
                        Number,
                    ),
            })
            .from(recipeImportItems)
            .where(
                and(
                    eq(recipeImportItems.importId, importId),
                    after === undefined ? undefined : gt(recipeImportItems.ordinal, after),
                ),
            )
            .orderBy(asc(recipeImportItems.ordinal))
            .limit(limit);

        return rows.map(
            ({
                fileCuisine,
                fileServings,
                filePrepTimeMinutes,
                fileCookTimeMinutes,
                fileTotalTimeMinutes,
                ingredientLineCount,
                stepCount,
                ...row
            }) => ({
                ...toItem({ ...row, payload: null }),
                saveFacts: {
                    file: {
                        cuisine: fileCuisine,
                        servings: fileServings,
                        prepTimeMinutes: filePrepTimeMinutes,
                        cookTimeMinutes: fileCookTimeMinutes,
                        totalTimeMinutes: fileTotalTimeMinutes,
                    },
                    ingredientLineCount,
                    stepCount,
                },
            }),
        );
    }

    /**
     * The items at these stages, oldest ordinal first, optionally with their payloads (the parse step needs the lines).
     *
     * @sideEffect Reads.
     */
    public async findByStage(
        importId: string,
        stages: readonly ImportStage[],
        limit: number,
        options: { readonly withPayload: boolean },
    ): Promise<ImportItem[]> {
        const where = and(eq(recipeImportItems.importId, importId), inArray(recipeImportItems.stage, [...stages]));
        const order = asc(recipeImportItems.ordinal);

        if (options.withPayload) {
            return (await this.db.select().from(recipeImportItems).where(where).orderBy(order).limit(limit)).map(
                toItem,
            );
        }

        const rows = await this.db
            .select({ ...itemColumnsWithoutPayload() })
            .from(recipeImportItems)
            .where(where)
            .orderBy(order)
            .limit(limit);

        return rows.map((row) => toListedItem(row));
    }

    /**
     * The items that can be given a parse job NOW: still received or parsing, holding no job, and paid. An unpaid item is NOT
     * here (it waits for the allowance), and neither is a REFUSED one (it is never parsed) or one that already holds a job.
     *
     * ⛔ Selected in SQL rather than filtered from a page of everything, so an import with a thousand items already in flight
     * does not starve the ones that are ready for a job (head-of-line blocking). LEAST RECENTLY LOOKED AT first, with
     * {@link deferItem} to send one that could not start to the back, so a start that keeps failing does not hold the front.
     *
     * @sideEffect Reads.
     */
    public async findNeedingJob(importId: string, limit: number): Promise<ImportItem[]> {
        return (
            await this.db
                .select()
                .from(recipeImportItems)
                .where(
                    and(
                        eq(recipeImportItems.importId, importId),
                        inArray(recipeImportItems.stage, ['received', 'parsing']),
                        isNull(recipeImportItems.parseJobId),
                        isNull(recipeImportItems.refusal),
                        isNotNull(recipeImportItems.allowanceSpentAt),
                    ),
                )
                .orderBy(asc(recipeImportItems.updatedAt), asc(recipeImportItems.ordinal))
                .limit(limit)
        ).map(toItem);
    }

    /**
     * The items that hold a parse job and are not matched yet, least recently looked at first, without payloads.
     *
     * ⛔ Ordered by `updated_at`, with {@link deferItem} to send a job that has not landed to the back: jobs that stay `running`
     * (the worker is stuck) or `partial` (waiting on a retry) would otherwise stay at the front of every call and hold every
     * later item out of matching until the job's 24-hour TTL.
     *
     * @sideEffect Reads.
     */
    public async findParsing(importId: string, limit: number): Promise<ImportItem[]> {
        const rows = await this.db
            .select({ ...itemColumnsWithoutPayload() })
            .from(recipeImportItems)
            .where(
                and(
                    eq(recipeImportItems.importId, importId),
                    eq(recipeImportItems.stage, 'parsing'),
                    isNotNull(recipeImportItems.parseJobId),
                ),
            )
            .orderBy(asc(recipeImportItems.updatedAt), asc(recipeImportItems.ordinal))
            .limit(limit);

        return rows.map((row) => toListedItem(row));
    }

    /**
     * The matched items worth trying to save: those the cook has said where the recipe came from (an item cannot be saved
     * without), LEAST RECENTLY LOOKED AT first. Payloads included (the save builds the recipe from it).
     *
     * ⛔ An item whose hold still APPLIES to this cook is left out ({@link holdItem}, `holdApplies`): looking at it again would
     * re-queue it forever for nothing. A hold applies at the current revision, and for a cause the cook's facts decide (the
     * label, a create refusal) only under the facts it was judged under, so an upgrade or a containment change brings the
     * item back with no decision (review M1 on #220). `IS NOT DISTINCT FROM`: an item never held has a NULL hold.
     *
     * @param cookKey - The asking cook's facts (`cookKeyOf`).
     *
     * ⛔ Ordered by `updated_at`, with {@link deferItem} to send a looked-at-but-not-saved item to the back, so an item that
     * cannot be saved yet (its review is open, a food is down, its visibility is refused) does not hold the same place at the
     * front of every call and starve the ones behind it.
     *
     * @sideEffect Reads.
     */
    public async findSaveCandidates(importId: string, limit: number, cookKey: string): Promise<ImportItem[]> {
        return (
            await this.db
                .select()
                .from(recipeImportItems)
                .where(
                    and(
                        eq(recipeImportItems.importId, importId),
                        eq(recipeImportItems.stage, 'matched'),
                        isNotNull(recipeImportItems.statementKind),
                        // ⛔ `holdApplies` (importHold.ts) in SQL, reading the SAME list of cook-dependent reasons: a hold is out
                        // of the queue only while it is at the current revision AND, for a cause the cook's facts decide,
                        // judged under THIS cook's facts. A hold with no reason predates 0082 and is read as a cause in the item.
                        sql`NOT (
                            ${recipeImportItems.heldAtRev} IS NOT DISTINCT FROM ${recipeImportItems.decisionRev}
                            AND (
                                ${notInArray(sql`COALESCE(${recipeImportItems.heldReason}, 'item')`, [...COOK_DEPENDENT_HOLD_REASONS])}
                                OR ${recipeImportItems.heldCookKey} = ${cookKey}
                            )
                        )`,
                    ),
                )
                .orderBy(asc(recipeImportItems.updatedAt), asc(recipeImportItems.ordinal))
                .limit(limit)
        ).map(toItem);
    }

    /**
     * Count one save of an item that failed for a cause no rule recognises, at the revision the save READ. A decision that
     * landed since then reset the count (every write that moves `decision_rev` does), so this one counts nothing.
     *
     * @param decisionRev - The item's `decision_rev` as the save read it.
     * @returns The failures in a row at that revision, this one included; `undefined` when the revision moved.
     * @sideEffect Writes `save_failures`.
     */
    public async countSaveFailure(importId: string, ordinal: number, decisionRev: number): Promise<number | undefined> {
        const [counted] = await this.db
            .update(recipeImportItems)
            .set({ saveFailures: sql`${recipeImportItems.saveFailures} + 1` })
            .where(
                and(
                    eq(recipeImportItems.importId, importId),
                    eq(recipeImportItems.ordinal, ordinal),
                    eq(recipeImportItems.decisionRev, decisionRev),
                ),
            )
            .returning({ saveFailures: recipeImportItems.saveFailures });

        return counted?.saveFailures;
    }

    /**
     * Send an item that was looked at but could not be saved to the back of the line. Touches the item only, never the
     * import's activity clock (a deferral is not the cook's activity).
     *
     * @sideEffect Writes `updated_at`.
     */
    public async deferItem(importId: string, ordinal: number): Promise<void> {
        await this.db
            .update(recipeImportItems)
            .set({ updatedAt: sql`clock_timestamp()` })
            .where(and(eq(recipeImportItems.importId, importId), eq(recipeImportItems.ordinal, ordinal)));
    }

    /**
     * Hold an item the save cannot save, with why, until something that could change the outcome changes.
     *
     * Fenced on the revision the save READ: a decision that landed while the save was looking moved the revision, so the hold
     * is not written and that decision is looked at on the next call. No later write clears the hold: the next decision moves
     * `decision_rev` past it, and for a cause the cook's facts decide, a cook with other facts is not held by it
     * ({@link findSaveCandidates}). Touches neither `updated_at` nor the import's activity clock (a hold is not the cook's
     * activity).
     *
     * @param decisionRev - The item's `decision_rev` as the save read it.
     * @param hold - Why, and for a cause the cook's facts decide, the facts it was judged under (`holdOf`).
     * @returns Whether the item is now held (`false`: it changed in between).
     * @sideEffect Writes `held_at_rev`, `held_reason` and `held_cook_key`.
     */
    public async holdItem(importId: string, ordinal: number, decisionRev: number, hold: ImportHold): Promise<boolean> {
        const held = await this.db
            .update(recipeImportItems)
            .set({ heldAtRev: decisionRev, heldReason: hold.reason, heldCookKey: hold.cookKey })
            .where(
                and(
                    eq(recipeImportItems.importId, importId),
                    eq(recipeImportItems.ordinal, ordinal),
                    eq(recipeImportItems.decisionRev, decisionRev),
                ),
            )
            .returning({ ordinal: recipeImportItems.ordinal });

        return held.length > 0;
    }

    /**
     * Record what the cook says about one item.
     *
     * @returns `ok`; `saved` (an item is saved once: the edit belongs in the editor); `missing`.
     * @sideEffect Writes the item and the activity clock.
     */
    public async recordChoices(
        importId: string,
        ordinal: number,
        patch: ChoicesPatch,
    ): Promise<'ok' | 'saved' | 'missing'> {
        const outcome = await this.recordChoicesBatch(importId, [{ ordinal, ...patch }]);

        return outcome.kind;
    }

    /**
     * Record choices for several items, all or nothing.
     *
     * @returns `ok`, or the first item that is saved or missing, with nothing written.
     * @sideEffect Writes the items and the activity clock.
     */
    public async recordChoicesBatch(
        importId: string,
        entries: readonly (ChoicesPatch & { readonly ordinal: number })[],
    ): Promise<{ readonly kind: 'ok' } | { readonly kind: 'saved' | 'missing'; readonly ordinal: number }> {
        return this.db.transaction(async (tx) => {
            await lockImportHeader(tx, importId);

            const held = await tx
                .select({ ...itemColumnsWithoutPayload() })
                .from(recipeImportItems)
                .where(
                    and(
                        eq(recipeImportItems.importId, importId),
                        inArray(
                            recipeImportItems.ordinal,
                            entries.map((entry) => entry.ordinal),
                        ),
                    ),
                )
                .for('update');
            const byOrdinal = new Map(held.map((row) => [row.ordinal, toListedItem(row)] as const));

            const unwritable = unwritableEntryOf(entries, byOrdinal);

            if (unwritable !== undefined) {
                return unwritable;
            }

            // ⛔ A replay that changes nothing writes nothing: moving the revision would release a hold for no decision.
            const changed = entries
                .map((entry) => ({ ordinal: entry.ordinal, patch: choicesColumnsOf(entry) }))
                .filter(({ ordinal, patch }) => !isNoopPatch(byOrdinal.get(ordinal), patch));

            for (const { ordinal, patch } of changed) {
                await tx
                    .update(recipeImportItems)
                    .set({ ...patch, ...BUMP_DECISION_REV, updatedAt: sql`now()` })
                    .where(and(eq(recipeImportItems.importId, importId), eq(recipeImportItems.ordinal, ordinal)));
            }

            await touchImport(tx, importId);

            return { kind: 'ok' as const };
        });
    }

    /**
     * Spend the allowance for the next unpaid items, in ordinal order.
     *
     * @param userId - The verified caller; only their import is paid for.
     * @param importId - The import.
     * @param request - The most items to pay now, and whether the cook holds a paid plan and which kind of principal they are (the bulk limit is per plan, and a test principal has none).
     * @returns The items paid (fewer than `limit` when the day's room ran short), `nothing` when none was unpaid, or `refused`.
     * @sideEffect Locks the unpaid items, then the user's allowance; writes the ledger and `allowance_spent_at`.
     */
    public async payUnpaid(
        userId: string,
        importId: string,
        request: { readonly limit: number; readonly isPremium: boolean; readonly principalKind: PrincipalKind },
    ): Promise<PayOutcome> {
        return this.db.transaction(async (tx): Promise<PayOutcome> => {
            await lockImportHeader(tx, importId);

            const unpaid = await tx.execute<{ ordinal: number }>(sql`
                SELECT i.ordinal
                  FROM recipe_import_items i
                  JOIN recipe_imports h ON h.id = i.import_id
                 WHERE i.import_id = ${importId}
                   AND h.user_id = ${userId}
                   AND i.stage = 'received'
                   AND i.allowance_spent_at IS NULL
                   AND i.refusal IS NULL
                 ORDER BY i.ordinal
                 LIMIT ${request.limit}
                   FOR UPDATE OF i
            `);

            if (unpaid.rows.length === 0) {
                return { kind: 'nothing' };
            }

            const admission = await this.allowance.admit(tx, userId, {
                channel: 'bulk',
                isPremium: request.isPremium,
                principalKind: request.principalKind,
                units: unpaid.rows.length,
            });

            if (admission.kind === 'refused') {
                return { kind: 'refused', resetsAt: admission.resetsAt };
            }

            const ordinals = unpaid.rows.slice(0, admission.units).map((row) => row.ordinal);

            await tx
                .update(recipeImportItems)
                .set({ allowanceSpentAt: sql`now()`, updatedAt: sql`now()` })
                .where(and(eq(recipeImportItems.importId, importId), inArray(recipeImportItems.ordinal, ordinals)));
            await touchImport(tx, importId);

            return { kind: 'paid', ordinals };
        });
    }

    /**
     * Name the parse job an item is on, once per generation. Naming the same job again is a no-op that answers `true`.
     *
     * @returns Whether the item now names that job.
     * @sideEffect Writes the item.
     */
    public async attachJob(importId: string, ordinal: number, generation: number, jobId: string): Promise<boolean> {
        const attached = await this.db
            .update(recipeImportItems)
            .set({ parseJobId: jobId, stage: 'parsing', updatedAt: sql`now()` })
            .where(
                and(
                    eq(recipeImportItems.importId, importId),
                    eq(recipeImportItems.ordinal, ordinal),
                    eq(recipeImportItems.parseGeneration, generation),
                    inArray(recipeImportItems.stage, ['received', 'parsing']),
                    sql`${recipeImportItems.allowanceSpentAt} IS NOT NULL`,
                    sql`(${recipeImportItems.parseJobId} IS NULL OR ${recipeImportItems.parseJobId} = ${jobId})`,
                ),
            )
            .returning({ ordinal: recipeImportItems.ordinal });

        return attached.length > 0;
    }

    /**
     * Let go of a job that expired before the item was matched: bump the generation (so the next job has a new id) and clear
     * the reference. The item stays paid; it will be given a new job without being charged again.
     *
     * @returns Whether this call did it (a second call finds the generation moved). @sideEffect Writes the item.
     */
    public async detachExpiredJob(importId: string, ordinal: number, generation: number): Promise<boolean> {
        const detached = await this.db
            .update(recipeImportItems)
            .set({ parseGeneration: generation + 1, parseJobId: null, stage: 'parsing', updatedAt: sql`now()` })
            .where(
                and(
                    eq(recipeImportItems.importId, importId),
                    eq(recipeImportItems.ordinal, ordinal),
                    eq(recipeImportItems.parseGeneration, generation),
                    eq(recipeImportItems.stage, 'parsing'),
                ),
            )
            .returning({ ordinal: recipeImportItems.ordinal });

        return detached.length > 0;
    }

    /**
     * Copy an item's match lines into the import's own rows and move it to `matched`, once.
     *
     * The stage compare-and-swap comes FIRST, so a second snapshot writes nothing. The lines are written in the same
     * transaction, so an item is never `matched` with half its lines.
     *
     * @returns Whether this call took the snapshot. @sideEffect Writes the item and its lines.
     */
    public async snapshot(importId: string, ordinal: number, lines: readonly NewImportLine[]): Promise<boolean> {
        return this.db.transaction(async (tx) => {
            await lockImportHeader(tx, importId);

            const claimed = await tx
                .update(recipeImportItems)
                .set({ stage: 'matched', matchedAt: sql`now()`, updatedAt: sql`now()` })
                .where(
                    and(
                        eq(recipeImportItems.importId, importId),
                        eq(recipeImportItems.ordinal, ordinal),
                        eq(recipeImportItems.stage, 'parsing'),
                    ),
                )
                .returning({ ordinal: recipeImportItems.ordinal });

            if (claimed.length === 0) {
                return false;
            }

            if (lines.length > 0) {
                await tx.insert(recipeImportLines).values(
                    lines.map((line) => ({
                        importId,
                        ordinal,
                        ...line,
                        candidates: [...line.candidates],
                    })),
                );
            }

            await touchImport(tx, importId);

            return true;
        });
    }

    /**
     * The import's locks for the save of one item, header then item, INSIDE the recipe's own transaction and before it
     * takes the private-slot lock: the order every paste and job transaction shares. A header or item that is gone locks
     * nothing: the recipe's own writes or {@link claimSave} then fail, and the transaction rolls back.
     *
     * @param tx - The recipe's transaction.
     * @sideEffect Takes two row locks.
     */
    public async lockForSave(tx: RecipeTx, importId: string, ordinal: number): Promise<void> {
        await lockImportHeader(tx, importId);
        await tx
            .select({ ordinal: recipeImportItems.ordinal })
            .from(recipeImportItems)
            .where(and(eq(recipeImportItems.importId, importId), eq(recipeImportItems.ordinal, ordinal)))
            .for('update');
    }

    /**
     * Take the save of an item, INSIDE the recipe's own transaction. Call it right after the recipe row is written: a second
     * save finds zero rows and throws, which rolls the second recipe back.
     *
     * ⛔ THE FENCE. The claim holds only if the item's `decision_rev` is still the one the save READ before it spent seconds
     * building the recipe. A statement, a visibility, a review mark or a pick written in between moved it, so the recipe in this
     * transaction was built from a decision that is no longer the cook's: it rolls back, and the next call saves from the new one.
     *
     * @param tx - The recipe's transaction.
     * @param decisionRev - The `decisionRev` of the item as the save read it.
     * @throws {ImportItemAlreadyClaimedError} when the item was saved first. {@link ImportItemChangedError} when a decision
     *   moved the fence. A missing statement is the table's CHECK.
     * @sideEffect Writes the item (and sheds its payload) and the activity clock.
     */
    public async claimSave(
        tx: RecipeTx,
        importId: string,
        ordinal: number,
        recipeId: string,
        decisionRev: number,
    ): Promise<void> {
        await lockImportHeader(tx, importId);

        const claimed = await tx
            .update(recipeImportItems)
            .set({
                stage: 'saved',
                savedAt: sql`now()`,
                recipeId,
                payload: null,
                evidence: null,
                updatedAt: sql`now()`,
            })
            .where(
                and(
                    eq(recipeImportItems.importId, importId),
                    eq(recipeImportItems.ordinal, ordinal),
                    eq(recipeImportItems.stage, 'matched'),
                    isNull(recipeImportItems.savedAt),
                    eq(recipeImportItems.decisionRev, decisionRev),
                ),
            )
            .returning({ ordinal: recipeImportItems.ordinal });

        if (claimed.length === 0) {
            const [held] = await tx
                .select({ savedAt: recipeImportItems.savedAt })
                .from(recipeImportItems)
                .where(and(eq(recipeImportItems.importId, importId), eq(recipeImportItems.ordinal, ordinal)));

            // Saved by someone else: done. Anything else (a moved fence, or a stage that moved back) is a retry.
            throw held?.savedAt === null || held === undefined
                ? new ImportItemChangedError(ordinal)
                : new ImportItemAlreadyClaimedError(ordinal);
        }

        await touchImport(tx, importId);
    }
}

/** The item's columns but the payload and the page's facts (the list reads neither document). */
function itemColumnsWithoutPayload() {
    return {
        importId: recipeImportItems.importId,
        ordinal: recipeImportItems.ordinal,
        title: recipeImportItems.title,
        stage: recipeImportItems.stage,
        review: recipeImportItems.review,
        parseJobId: recipeImportItems.parseJobId,
        parseGeneration: recipeImportItems.parseGeneration,
        decisionRev: recipeImportItems.decisionRev,
        allowanceSpentAt: recipeImportItems.allowanceSpentAt,
        matchedAt: recipeImportItems.matchedAt,
        savedAt: recipeImportItems.savedAt,
        recipeId: recipeImportItems.recipeId,
        statementKind: recipeImportItems.statementKind,
        citation: recipeImportItems.citation,
        sourceKind: recipeImportItems.sourceKind,
        visibility: recipeImportItems.visibility,
        cuisine: recipeImportItems.cuisine,
        heldAtRev: recipeImportItems.heldAtRev,
        heldReason: recipeImportItems.heldReason,
        heldCookKey: recipeImportItems.heldCookKey,
        saveFailures: recipeImportItems.saveFailures,
        servings: recipeImportItems.servings,
        prepTimeMinutes: recipeImportItems.prepTimeMinutes,
        cookTimeMinutes: recipeImportItems.cookTimeMinutes,
        refusal: recipeImportItems.refusal,
        channel: recipeImportItems.channel,
        statementWordingVersion: recipeImportItems.statementWordingVersion,
        statementWordingLocale: recipeImportItems.statementWordingLocale,
        publicAttempts: recipeImportItems.publicAttempts,
        publicWriterCalls: recipeImportItems.publicWriterCalls,
        publicWriterCostMicroUsd: recipeImportItems.publicWriterCostMicroUsd,
        createdAt: recipeImportItems.createdAt,
        updatedAt: recipeImportItems.updatedAt,
    };
}

/**
 * Whether a patch of what an item is saved from changes nothing it already holds (an idempotent replay writes no row, so
 * it moves no revision and releases no hold). Pure.
 */
function isNoopPatch(held: ImportItem | undefined, columns: ReturnType<typeof choicesColumnsOf>): boolean {
    if (held === undefined) {
        return false;
    }

    // Compared over the keys the patch names, against the item's own columns: no second list of what a choice writes.
    const current: Readonly<Record<string, unknown>> = held;

    return Object.entries(columns).every(([key, value]) => isDeepStrictEqual(current[key], value));
}

/**
 * The first entry naming an item that is missing or already saved (an item is saved once: the edit belongs in the editor), or
 * `undefined` when every entry can be written. Pure.
 */
function unwritableEntryOf(
    entries: readonly { readonly ordinal: number }[],
    byOrdinal: ReadonlyMap<number, ImportItem>,
): { readonly kind: 'saved' | 'missing'; readonly ordinal: number } | undefined {
    for (const { ordinal } of entries) {
        const item = byOrdinal.get(ordinal);

        if (item === undefined || item.stage === 'saved') {
            return { kind: item === undefined ? 'missing' : 'saved', ordinal };
        }
    }

    return undefined;
}
