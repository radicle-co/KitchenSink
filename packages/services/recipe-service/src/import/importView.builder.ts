/**
 * `ImportViewBuilder` — the import view every route answers with: a `GET`, an `advance`, a cursor move, the choices (ADR-0072
 * §2, §8, §9).
 *
 * DESIGN PATTERN: **Builder / read model**. The view is derived at read time from facts the database holds, and nothing in it
 * is stored. Three rules live here:
 *
 *  1. **The allowance state is in the view.** An `advance` that reaches the allowance does the work it can pay for and answers
 *     `200` with this state (ADR-0072 §8 as amended), so the client keeps the progress it paid for and explains the pause
 *     from `used`, `limit` and `resetsAt`. The state is read with the same clock, window and rows the admission uses.
 *  2. **The pause and each item's issue are DERIVED** (`importItemIssueOf`, and the live slot count): a stored issue is wrong
 *     the moment the cook fixes it, the reason "flagged" is not stored either. What the save still needs (a cuisine, servings or
 *     times) is judged by the one policy over facts the page reads out of the payload in SQL (`importSaveGapOf`), never from
 *     the save's hold, and a refusal (`importRefusalOf`) is the stored fact the write set.
 *  3. **`version` digests what the view was built from, VERDICTS INCLUDED.** The review gate writes its verdict by key from the
 *     worker, so no counter this service bumps could see one land; the digest takes the verdicts on record for the import's
 *     lines as an input, read in SQL by either key a line holds.
 *
 * A page asks for ONE ROW MORE than it returns: `nextAfter` is set exactly when more follow.
 */
import { Inject, Injectable } from '@nestjs/common';

import { ImportAllowanceDal } from '../common/dal/importAllowance.dal.js';
import { sha256Hex } from '../common/sha256.js';
import { isPremiumPrincipal, type Principal } from '../auth/principal.js';
import type { RecipeDrizzle } from '../database/client.js';
import { DrizzleProvider } from '../database/database.module.js';
import type { ImportView } from '../recipes/import.schema.js';
import type { ImportHeader, RecipeImportsDal } from './dal/recipeImports.dal.js';
import type { ListedImportItem, RecipeImportItemsDal } from './dal/recipeImportItems.dal.js';
import { importItemIssueOf } from './domain/importItemIssue.js';
import { itemIssueFactsOf } from './domain/importItemIssueFacts.js';
import { statementOfColumns } from './domain/importStatement.js';
import { importViewVersionOf } from './domain/importViewVersion.js';
import { visibilityFactsOf } from './domain/importVisibility.js';
import { PRIVATE_SLOTS, type PrivateSlotsPort } from './privateSlots.port.js';
import { RECIPE_IMPORT_ITEMS_DAL, RECIPE_IMPORTS_DAL } from './import.tokens.js';
import { ItemOffers } from './publicVersion/itemOffers.js';

/** A page of items. */
export interface ItemPage {
    /** Items with an ordinal greater than this; omit for the first page. */
    readonly after?: number;
    readonly limit: number;
}

/** The view's item, as the wire carries it. */
type ViewItem = ImportView['items'][number];

@Injectable()
export class ImportViewBuilder {
    public constructor(
        @Inject(RECIPE_IMPORTS_DAL)
        private readonly imports: Pick<
            RecipeImportsDal,
            'countsByStage' | 'verdictFingerprint' | 'countUnsavedPrivate'
        >,
        @Inject(RECIPE_IMPORT_ITEMS_DAL) private readonly items: Pick<RecipeImportItemsDal, 'findPage'>,
        @Inject(ImportAllowanceDal) private readonly allowance: Pick<ImportAllowanceDal, 'stateOf'>,
        @Inject(DrizzleProvider) private readonly db: RecipeDrizzle,
        @Inject(PRIVATE_SLOTS) private readonly slots: PrivateSlotsPort,
        @Inject(ItemOffers) private readonly offers: Pick<ItemOffers, 'offersFor'>,
    ) {}

    /**
     * Build the view of one import for its owner.
     *
     * @param principal - The verified caller (their plan and containment judge each item's visibility).
     * @param header - The caller's import.
     * @param page - Which items to show.
     * @returns The view. @sideEffect Reads; writes nothing.
     */
    public async build(principal: Principal, header: ImportHeader, page: ItemPage): Promise<ImportView> {
        const [rows, counts, allowance, verdicts, hasSlot] = await Promise.all([
            this.items.findPage(header.id, page.after, page.limit + 1),
            this.imports.countsByStage(header.id),
            this.allowance.stateOf(this.db, header.userId, {
                isPremium: isPremiumPrincipal(principal),
                principalKind: principal.principalKind,
            }),
            this.imports.verdictFingerprint(header.id),
            this.slots.hasAvailable(principal),
        ]);
        const shown = rows.slice(0, page.limit);
        const last = shown.at(-1);
        const nextAfter = rows.length > page.limit && last !== undefined ? last.ordinal : null;
        const allowanceSpent = allowance.used >= allowance.limit;
        // Out of slots is derived, never stored (ADR-0073 §8): no free slot, and something unsaved would use one.
        const [outOfSlots, offers] = await Promise.all([
            hasSlot ? false : this.imports.countUnsavedPrivate(header.id).then((unsaved) => unsaved > 0),
            // The page's offer does not ask the writing budget; Start does.
            this.offers.offersFor(principal.userId, shown, { hasSlot, budgetSpent: false }),
        ]);
        const pause = outOfSlots ? { reason: 'outOfSlots' } : null;
        const items = shown.map((item) => ({
            ...this.itemOf(principal, header, item, { allowanceSpent, outOfSlots }),
            ...offers.get(item.ordinal),
        }));
        const cursorOrdinal = header.cursorOrdinal >= header.expectedTotal ? null : header.cursorOrdinal;
        const base = {
            id: header.id,
            matchMode: header.matchMode,
            visibility: header.visibility,
            cursorOrdinal,
            reviewClosed: header.reviewClosedAt !== null,
            expectedTotal: header.expectedTotal,
            allowance,
            pause,
            counts,
            items,
            nextAfter,
        };

        return {
            ...base,
            version: importViewVersionOf(
                {
                    header: {
                        id: header.id,
                        matchMode: header.matchMode,
                        visibility: header.visibility,
                        cursorOrdinal,
                        reviewClosed: base.reviewClosed,
                        expectedTotal: header.expectedTotal,
                    },
                    counts,
                    allowance,
                    pause,
                    items,
                    nextAfter,
                    verdicts,
                },
                sha256Hex,
            ),
        };
    }

    /** One item as the list shows it, with the issue that keeps it from being saved. Pure given its inputs. */
    private itemOf(
        principal: Principal,
        header: ImportHeader,
        item: ListedImportItem,
        read: { readonly allowanceSpent: boolean; readonly outOfSlots: boolean },
    ): ViewItem {
        const statement = statementOfColumns(item);
        const issue = importItemIssueOf(
            itemIssueFactsOf({
                item,
                statement,
                requested: item.visibility ?? header.visibility,
                cook: visibilityFactsOf(principal),
                saveFacts: item.saveFacts,
                outOfSlots: read.outOfSlots,
                allowanceSpent: read.allowanceSpent,
            }).facts,
        );

        return {
            ordinal: item.ordinal,
            title: item.title,
            stage: item.stage,
            review: item.review,
            statement: statement ?? null,
            visibility: item.visibility,
            recipeId: item.recipeId,
            issue: issue === null ? null : { reason: issue },
        };
    }
}
