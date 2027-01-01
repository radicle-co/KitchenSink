/**
 * The bulk import's SAVE against a REAL database (LOCAL e2e, ADR-0072 §5 and §9): the real `ImportAdvanceService` over the
 * real import DALs, with every other collaborator taken from the booted app (the real `RecipesService.create`, ingredients,
 * matcher, line view reads), and only food stood in by its fake. The review on #220 named this gap: every save test below
 * the e2e tier hands the create path to a fake.
 *
 * ⚠️ The service is composed HERE, not read from the container: no module provides it on this branch yet (its route lands
 * with the controller). Each argument is the app's own instance or a real DAL over the same database, so nothing below the
 * service is a double.
 *
 * What a mocked create cannot prove, and each assertion is there to catch:
 *
 *  - the statement becomes the recipe's provenance on the stored row: a web copy is `imported_public` with source kind
 *    `public_web`, a book recipe `imported_physical`, and both keep the private visibility the cook chose;
 *  - the line origins reach `ingredients`: a bound line carries `bound_by` and its `import_line_id`, a line kept as written
 *    its link and no origin (kills: `lineOrigins` dropped on the way to `create`);
 *  - the cook's line is stored as the cook's own words: `source_line` holds the file's line and
 *    `source_line_transcribed_by_owner` is TRUE on every line, a line kept as written included (ADR-0090 section 2; kills: the
 *    import dropping `sourceLine`, or `create` no longer vouching for it);
 *  - the claim commits in the recipe's own transaction: the item is saved with the id of the recipe that was written;
 *  - an item the cook must unblock (no servings) is HELD at the revision the save read, and no recipe exists for it.
 */
import { eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { CallerToken } from '../../../src/auth/CallerToken.js';
import { ImportAllowanceDal } from '../../../src/common/dal/importAllowance.dal.js';
import { createRecipeDrizzle, type RecipeDrizzle } from '../../../src/database/client.js';
import { authorHandles, recipes as recipesTable, recipeImports } from '../../../src/database/schema/index.js';
import type { Writer } from '../../../src/database/unitOfWork.js';
import { makePrincipal } from '../../../src/import/__fixtures__/importFixtures.js';
import { RecipeImportItemsDal } from '../../../src/import/dal/recipeImportItems.dal.js';
import { RecipeImportLinesDal, type NewImportLine } from '../../../src/import/dal/recipeImportLines.dal.js';
import { lockImportHeader } from '../../../src/import/dal/importLocks.js';
import { RecipeImportsDal } from '../../../src/import/dal/recipeImports.dal.js';
import { DEFAULT_IMPORT_ADVANCE_LIMITS } from '../../../src/import/domain/importLimits.js';
import { ImportAdvanceService } from '../../../src/import/importAdvance.service.js';
import { ImportLineView } from '../../../src/import/importLineView.js';
import { ImportViewBuilder } from '../../../src/import/importView.builder.js';
import { ItemOffers } from '../../../src/import/publicVersion/itemOffers.js';
import { privateSlotsOf } from '../../../src/import/privateSlots.port.js';
import { PrivateSlotsDal } from '../../../src/recipes/dal/privateSlots.dal.js';
import { FREE_PRIVATE_SLOT_LIMIT as LIMIT } from '../../../src/recipes/domain/privateSlotPolicy.js';
import { FoodLookupsDal } from '../../../src/ingredients/dal/foodLookups.dal.js';
import { FoodRefsGateway } from '../../../src/ingredients/foodRefs.gateway.js';
import { IngredientsService } from '../../../src/ingredients/ingredients.service.js';
import { MatchProposalService, PARSE_JOB_MATCHES_DAL } from '../../../src/recipes/matchProposal.service.js';
import { CURATION_DISAGREEMENT_SINK } from '../../../src/recipes/parseJobMatchView.js';
import { ParseJobsService } from '../../../src/recipes/parseJobs.service.js';
import { RecipesService } from '../../../src/recipes/recipes.service.js';
import { RECIPE_LINE_VERIFICATIONS_DAL } from '../../../src/recipes/recipes.tokens.js';
import { bootRecipeApp, type BootedRecipeApp } from '../harness.js';
import { deleteBindingsMatching } from '../../support/bindingCleanup.js';
import { bearerFor, startFoodFake, type FoodFake } from '../../support/foodFake.js';
import { recipeDb } from '../../support/roleDb.js';

const roleDb = recipeDb();

const SCOPE = 'e2e-import-save';
const COOK = '01JIMPORTSAVEE2E000000COOK';
const FULL_COOK = '01JIMPORTSAVEE2E00000FULL0';
const FLOUR = `${SCOPE}-flour`;
const WEB = 0;
const BOOK = 1;
const HELD = 2;
const PERSON = 3;

let booted: BootedRecipeApp;
let pool: pg.Pool;
let food: FoodFake;

const recipe = (title: string, ingredientLines: readonly string[], servings?: number) => ({
    title: `${SCOPE} ${title}`,
    cuisine: 'American',
    ...(servings === undefined ? {} : { servings }),
    prepTimeMinutes: 5,
    cookTimeMinutes: 10,
    totalTimeMinutes: 15,
    ingredientLines: [...ingredientLines],
    steps: [{ instruction: 'Mix and cook.' }],
});

/** A snapshot line as the matcher would leave it. */
function line(sourceLine: string, name: string, overrides: Partial<NewImportLine> = {}): NewImportLine {
    return {
        lineIndex: 0,
        foodIndex: 0,
        sourceLine,
        lineDigest: `ld-${name}`,
        judgementDigest: `jd-${name}`,
        phrase: name,
        quantity: '2',
        quantityHigh: null,
        unit: 'cup',
        statedQuantity: null,
        statedQuantityHigh: null,
        statedUnit: null,
        preparation: null,
        name,
        displayText: null,
        note: null,
        matchedBy: null,
        foodId: null,
        foodVariantId: null,
        rung: null,
        margin: null,
        candidates: [],
        verificationKey: null,
        review: null,
        ...overrides,
    };
}

/** The advance service over the real import DALs and the booted app's own collaborators. */
function composeAdvance(
    app: BootedRecipeApp['app'],
    db: RecipeDrizzle,
    create?: RecipesService['create'],
): ImportAdvanceService {
    const imports = new RecipeImportsDal(db);
    const allowance = new ImportAllowanceDal();
    const items = new RecipeImportItemsDal(db, allowance);
    const lines = new RecipeImportLinesDal(db);
    const recipes = app.get(RecipesService);
    const slots = privateSlotsOf(recipes);

    return new ImportAdvanceService(
        imports,
        items,
        lines,
        app.get(ParseJobsService),
        app.get(PARSE_JOB_MATCHES_DAL),
        app.get(MatchProposalService),
        new ImportLineView(
            app.get(RECIPE_LINE_VERIFICATIONS_DAL),
            app.get(FoodRefsGateway),
            app.get(FoodLookupsDal),
            lines,
            app.get(CURATION_DISAGREEMENT_SINK),
        ),
        app.get(IngredientsService),
        create === undefined ? recipes : { create },
        slots,
        new ImportViewBuilder(imports, items, allowance, db, slots, new ItemOffers(db, false)),
        DEFAULT_IMPORT_ADVANCE_LIMITS,
    );
}

interface ItemRow {
    readonly ordinal: number;
    readonly saved: boolean;
    readonly recipe_id: string | null;
    readonly held_at_rev: number | null;
    readonly decision_rev: number;
}

interface RecipeRow {
    readonly id: string;
    readonly title: string;
    readonly visibility: string;
    readonly source_type: string;
    readonly source_kind: string | null;
    readonly source_url: string | null;
    readonly statement_kind: string | null;
}

describe('the bulk import saves through the real create path (LOCAL e2e, real Postgres)', () => {
    let importId: string;
    let lineIds: Map<number, string>;
    let items: ItemRow[];
    let recipes: RecipeRow[];
    let privateBefore: number;

    beforeAll(async () => {
        food = await startFoodFake();
        food.foods.set(FLOUR, { name: 'Wheat flour', status: 'RESOLVED' });
        process.env['FOOD_SERVICE_URL'] = food.origin;

        booted = await bootRecipeApp({ databaseUrl: roleDb.appUrl, devAuthUserId: COOK });
        pool = new pg.Pool({ connectionString: roleDb.appUrl, max: 3 });

        const db = createRecipeDrizzle(pool);
        const imports = new RecipeImportsDal(db);
        const itemsDal = new RecipeImportItemsDal(db, new ImportAllowanceDal());
        const created = await imports.insertHeader(COOK, {
            id: crypto.randomUUID(),
            matchMode: 'bindBest',
            visibility: 'private',
            expectedTotal: 3,
        });

        if (created.kind === 'foreign') {
            throw new Error('unexpected foreign import');
        }

        importId = created.header.id;
        await itemsDal.upsertItems(importId, [
            {
                ordinal: WEB,
                recipe: recipe('web pancakes', ['2 cups flour'], 4),
                statement: { kind: 'public_web', citation: 'https://www.example.com/pancakes' },
            },
            {
                ordinal: BOOK,
                recipe: recipe('book stew', [`a pinch of ${SCOPE} mix`], 6),
                statement: { kind: 'book', citation: 'The Family Cookbook, page 12' },
            },
            {
                ordinal: HELD,
                recipe: recipe('no servings', ['2 cups flour']),
                statement: { kind: 'authored' },
            },
            {
                ordinal: PERSON,
                recipe: recipe('aunt soup', ['2 cups flour'], 4),
                statement: { kind: 'fromPerson' },
            },
        ]);
        // Paid and parsed: the save is what this suite is about, and a parse job lives in another service's queue.
        await pool.query(
            `UPDATE recipe_import_items SET stage = 'parsing', allowance_spent_at = now() WHERE import_id = $1`,
            [importId],
        );

        const flourLine = line('2 cups flour', 'flour', {
            matchedBy: 'lexical',
            foodId: FLOUR,
            rung: 'head',
            margin: 0.4,
            candidates: [{ kind: 'root', id: FLOUR, rung: 'head', isDefault: false }],
            verificationKey: `${SCOPE}-key`,
            review: 'owed',
        });

        await itemsDal.snapshot(importId, WEB, [flourLine]);
        await itemsDal.snapshot(importId, BOOK, [line(`a pinch of ${SCOPE} mix`, `${SCOPE} mix`, { quantity: null })]);
        await itemsDal.snapshot(importId, HELD, [flourLine]);
        await itemsDal.snapshot(importId, PERSON, [flourLine]);

        const snapshotted = await pool.query<{ ordinal: number; id: string }>(
            `SELECT ordinal, id::text AS id FROM recipe_import_lines WHERE import_id = $1`,
            [importId],
        );

        lineIds = new Map(snapshotted.rows.map((row) => [row.ordinal, row.id]));

        const advance = composeAdvance(booted.app, db);
        const caller = CallerToken.fromAuthorizationHeader(bearerFor(COOK));

        privateBefore = Number(
            (
                await pool.query<{ n: string }>(
                    `SELECT COUNT(*) AS n FROM recipes WHERE owner_id = $1 AND visibility = 'private'`,
                    [COOK],
                )
            ).rows[0]?.n,
        );

        // Each advance does a bounded step; three is more than three items need.
        for (let step = 0; step < 3; step += 1) {
            await advance.advance(makePrincipal({ userId: COOK }), caller, importId);
        }

        items = (
            await pool.query<ItemRow>(
                `SELECT ordinal, saved_at IS NOT NULL AS saved, recipe_id::text AS recipe_id, held_at_rev, decision_rev
                   FROM recipe_import_items WHERE import_id = $1 ORDER BY ordinal`,
                [importId],
            )
        ).rows;
        recipes = (
            await pool.query<RecipeRow>(
                `SELECT id::text AS id, title, visibility, source_type, source_kind, source_url, statement_kind
                   FROM recipes WHERE owner_id = $1 ORDER BY title`,
                [COOK],
            )
        ).rows;
    });

    afterAll(async () => {
        if (pool !== undefined) {
            await pool.query(`DELETE FROM recipes WHERE owner_id = $1`, [COOK]);
            await pool.query(`DELETE FROM recipe_imports WHERE user_id = $1`, [COOK]);
            await deleteBindingsMatching(pool, `${SCOPE}%`);
            await pool.end();
        }

        await booted?.close();
        await food?.close();
    });

    const recipeTitled = (title: string) => recipes.find((row) => row.title === `${SCOPE} ${title}`);
    const itemAt = (ordinal: number) => items.find((row) => row.ordinal === ordinal);

    async function originsOf(recipeId: string | undefined): Promise<(string | null)[][]> {
        const { rows } = await pool.query<{ bound_by: string | null; import_line_id: string | null }>(
            `SELECT bound_by, import_line_id::text AS import_line_id FROM ingredients WHERE recipe_id = $1 ORDER BY sort_order`,
            [recipeId],
        );

        return rows.map((row) => [row.bound_by, row.import_line_id]);
    }

    it('saves the web copy as imported_public from public_web, private as the cook chose', () => {
        expect(recipeTitled('web pancakes')).toMatchObject({
            visibility: 'private',
            source_type: 'imported_public',
            source_kind: 'public_web',
            source_url: 'https://www.example.com/pancakes',
        });
    });

    it('saves the book recipe as imported_physical, private', () => {
        expect(recipeTitled('book stew')).toMatchObject({
            visibility: 'private',
            source_type: 'imported_physical',
            source_kind: 'book',
        });
    });

    it('⛔ saves "From another person" as a PRIVATE recipe with statement_kind fromPerson and no attestation row (S004-F)', async () => {
        expect(recipeTitled('aunt soup')).toMatchObject({ visibility: 'private', statement_kind: 'fromPerson' });
        expect(itemAt(PERSON)).toMatchObject({ saved: true, recipe_id: recipeTitled('aunt soup')?.id });
        expect(
            (
                await pool.query(`SELECT 1 FROM recipe_statement_attestations WHERE recipe_id = $1`, [
                    recipeTitled('aunt soup')?.id,
                ])
            ).rowCount,
        ).toBe(0);
        // The saved item holds a slot like the other two private saves: three more private recipes than before the advance.
        expect(recipes.filter((row) => row.visibility === 'private').length - privateBefore).toBe(3);
    });

    it('writes the line origins: a bound line is autoBest with its link, a line kept as written has its link only', async () => {
        expect(await originsOf(recipeTitled('web pancakes')?.id)).toStrictEqual([['autoBest', lineIds.get(WEB)]]);
        expect(await originsOf(recipeTitled('book stew')?.id)).toStrictEqual([[null, lineIds.get(BOOK)]]);
    });

    it('⛔ stores each line as the cook’s own words: the file’s raw line, flagged transcribed by the owner (ADR-0090 §2)', async () => {
        const sourceOf = async (title: string) =>
            (
                await pool.query<{ source_line: string | null; source_line_transcribed_by_owner: boolean }>(
                    `SELECT source_line, source_line_transcribed_by_owner FROM ingredients WHERE recipe_id = $1 ORDER BY sort_order`,
                    [recipeTitled(title)?.id],
                )
            ).rows;

        expect(await sourceOf('web pancakes')).toStrictEqual([
            { source_line: '2 cups flour', source_line_transcribed_by_owner: true },
        ]);
        expect(await sourceOf('book stew')).toStrictEqual([
            { source_line: `a pinch of ${SCOPE} mix`, source_line_transcribed_by_owner: true },
        ]);
    });

    it('claims each saved item with the id of the recipe that was written', () => {
        expect(itemAt(WEB)).toMatchObject({ saved: true, recipe_id: recipeTitled('web pancakes')?.id });
        expect(itemAt(BOOK)).toMatchObject({ saved: true, recipe_id: recipeTitled('book stew')?.id });
    });

    it('⛔ holds the item with no servings at the revision the save read, and writes no recipe for it', () => {
        const held = itemAt(HELD);

        expect(held).toMatchObject({ saved: false, recipe_id: null });
        expect(held?.held_at_rev).toBe(held?.decision_rev);
        expect(recipeTitled('no servings')).toBeUndefined();
    });
});

/**
 * FREE15 AE5 and the paste/URL path's slot refusal (ADR-0073): a free cook two slots under the limit imports three
 * private items. The import (paste and URL share it) saves two, so the cook is AT the limit, and the third is refused
 * by the real create path with PRIVATE_SLOTS_FULL, which pauses it: no recipe is written and the item stays unsaved.
 */
describe('the bulk import stops at the free private limit (LOCAL e2e, real Postgres)', () => {
    const THIRD = 2;

    beforeAll(async () => {
        food = await startFoodFake();
        process.env['FOOD_SERVICE_URL'] = food.origin;

        booted = await bootRecipeApp({ databaseUrl: roleDb.appUrl, devAuthUserId: FULL_COOK });
        pool = new pg.Pool({ connectionString: roleDb.appUrl, max: 3 });
    });

    afterAll(async () => {
        try {
            await pool.query(`DELETE FROM recipes WHERE owner_id = $1`, [FULL_COOK]);
            await pool.query(`DELETE FROM recipe_imports WHERE user_id = $1`, [FULL_COOK]);
        } finally {
            await pool.end();
            await booted.close();
            await food.close();
        }
    });

    it('⛔ saves two private items for a cook two slots under the limit, then pauses the third at the limit and writes no recipe for it', async () => {
        const db = createRecipeDrizzle(pool);

        await db.insert(recipesTable).values(
            Array.from({ length: LIMIT - 2 }, (_, index) => ({
                ownerId: FULL_COOK,
                title: `${SCOPE} held ${String(index)}`,
                servings: 1,
                prepTimeMinutes: 1,
                cookTimeMinutes: 1,
                totalTimeMinutes: 2,
                cuisine: 'Italian',
                ingredientNamesText: 'seeded',
                visibility: 'private' as const,
            })),
        );

        const itemsDal = new RecipeImportItemsDal(db, new ImportAllowanceDal());
        const created = await new RecipeImportsDal(db).insertHeader(FULL_COOK, {
            id: crypto.randomUUID(),
            matchMode: 'bindBest',
            visibility: 'private',
            expectedTotal: 3,
        });

        if (created.kind === 'foreign') {
            throw new Error('unexpected foreign import');
        }

        const importId = created.header.id;
        const ordinals = [0, 1, THIRD];

        await itemsDal.upsertItems(
            importId,
            ordinals.map((ordinal) => ({
                ordinal,
                recipe: recipe(`slot item ${String(ordinal)}`, [`a pinch of ${SCOPE} mix ${String(ordinal)}`], 2),
                statement: { kind: 'authored' as const },
            })),
        );
        await pool.query(
            `UPDATE recipe_import_items SET stage = 'parsing', allowance_spent_at = now() WHERE import_id = $1`,
            [importId],
        );

        for (const ordinal of ordinals) {
            await itemsDal.snapshot(importId, ordinal, [
                line(`a pinch of ${SCOPE} mix ${String(ordinal)}`, `${SCOPE} mix ${String(ordinal)}`, {
                    quantity: null,
                }),
            ]);
        }

        const advance = composeAdvance(booted.app, db);
        const caller = CallerToken.fromAuthorizationHeader(bearerFor(FULL_COOK));

        for (let step = 0; step < 3; step += 1) {
            await advance.advance(makePrincipal({ userId: FULL_COOK }), caller, importId);
        }

        const saved = (
            await pool.query<{ ordinal: number; saved: boolean; recipe_id: string | null }>(
                `SELECT ordinal, saved_at IS NOT NULL AS saved, recipe_id::text AS recipe_id
                   FROM recipe_import_items WHERE import_id = $1 ORDER BY ordinal`,
                [importId],
            )
        ).rows;
        const held = await pool.query(
            `SELECT 1 FROM recipes WHERE owner_id = $1 AND visibility = 'private' AND deleted_at IS NULL`,
            [FULL_COOK],
        );
        const third = await pool.query(`SELECT 1 FROM recipes WHERE owner_id = $1 AND title = $2`, [
            FULL_COOK,
            `${SCOPE} slot item ${String(THIRD)}`,
        ]);

        // WHY the third is unsaved: the view derives the pause from the live slot count, so this fails if the item waits
        // or is held for any other reason.
        const header = await new RecipeImportsDal(db).findHeader(FULL_COOK, importId);

        if (header === undefined) {
            throw new Error('the import header is missing');
        }

        const allowance = new ImportAllowanceDal();
        const view = await new ImportViewBuilder(
            new RecipeImportsDal(db),
            new RecipeImportItemsDal(db, allowance),
            allowance,
            db,
            privateSlotsOf(booted.app.get(RecipesService)),
            new ItemOffers(db, false),
        ).build(makePrincipal({ userId: FULL_COOK }), header, { limit: 10 });

        expect(view.pause).toStrictEqual({ reason: 'outOfSlots' });
        expect(saved.map((row) => row.saved)).toStrictEqual([true, true, false]);
        expect(saved[THIRD]?.recipe_id).toBeNull();
        expect(held.rowCount).toBe(LIMIT);
        expect(third.rowCount).toBe(0);
    });
});

/**
 * Wait until PostgreSQL reports a session blocked BY the backend `pid`. The wait is long because the save plans and asks
 * food before it reaches its first lock.
 */
async function untilBlocking(pool: pg.Pool, pid: number | undefined): Promise<void> {
    await vi.waitFor(
        async () => {
            const blocked = await pool.query(`SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))`, [
                pid,
            ]);

            expect(blocked.rowCount).toBeGreaterThan(0);
        },
        { timeout: 15_000 },
    );
}

/**
 * B3a: the save shares its locks with two other writers, and neither may end in a deadlock (`40P01`). Each case starts the
 * other writer at the moment the save calls the create path (the advance's earlier statements take the header too, and a
 * writer that held it then would block a save that holds nothing), lets it take its first lock, waits until the database
 * reports the save blocked BY it, and only then takes the second. The order is forced by locks, never by time.
 */
describe('the import save and the writers it shares locks with (LOCAL e2e, real Postgres)', () => {
    const PASTE_COOK = '01JIMPORTSAVEE2E00000PASTE';
    const ERASED_COOK = '01JIMPORTSAVEE2E00000ERASE';
    const COOKS = [PASTE_COOK, ERASED_COOK];

    let other: pg.Pool;

    beforeAll(async () => {
        food = await startFoodFake();
        process.env['FOOD_SERVICE_URL'] = food.origin;

        booted = await bootRecipeApp({ databaseUrl: roleDb.appUrl, devAuthUserId: PASTE_COOK });
        pool = new pg.Pool({ connectionString: roleDb.appUrl, max: 3 });
        other = new pg.Pool({ connectionString: roleDb.appUrl, max: 1 });
    });

    afterAll(async () => {
        try {
            for (const cook of COOKS) {
                await pool.query(`DELETE FROM recipes WHERE owner_id = $1`, [cook]);
                await pool.query(`DELETE FROM recipe_imports WHERE user_id = $1`, [cook]);
                await pool.query(`DELETE FROM author_handles WHERE user_id = $1`, [cook]);
            }

            await deleteBindingsMatching(pool, `${SCOPE}%`);
        } finally {
            await other.end();
            await pool.end();
            await booted.close();
            await food.close();
        }
    });

    /** One private item of `cook`, parsed and snapshotted: the next advance saves it. */
    async function readyImport(db: RecipeDrizzle, cook: string): Promise<string> {
        const itemsDal = new RecipeImportItemsDal(db, new ImportAllowanceDal());
        const created = await new RecipeImportsDal(db).insertHeader(cook, {
            id: crypto.randomUUID(),
            matchMode: 'bindBest',
            visibility: 'private',
            expectedTotal: 1,
        });

        if (created.kind === 'foreign') {
            throw new Error('unexpected foreign import');
        }

        const importId = created.header.id;
        const text = `a pinch of ${SCOPE} mix ${cook}`;

        await itemsDal.upsertItems(importId, [
            { ordinal: 0, recipe: recipe('locked', [text], 2), statement: { kind: 'authored' } },
        ]);
        await pool.query(
            `UPDATE recipe_import_items SET stage = 'parsing', allowance_spent_at = now() WHERE import_id = $1`,
            [importId],
        );
        await itemsDal.snapshot(importId, 0, [line(text, `${SCOPE} mix ${cook}`, { quantity: null })]);

        return importId;
    }

    /**
     * Run ONE advance of `cook`'s import while another transaction takes `first` as the save reaches the create path, and
     * `second` once the save is blocked by it.
     *
     * @returns What the save's create threw, or undefined. The advance swallows that error, so a save that PostgreSQL ended
     *   shows only here.
     * @throws Whatever the other transaction's statements threw.
     */
    async function saveAgainst(
        db: RecipeDrizzle,
        cook: string,
        importId: string,
        first: (tx: Writer) => Promise<unknown>,
        second: (tx: Writer) => Promise<unknown>,
    ): Promise<unknown> {
        const otherDb = createRecipeDrizzle(other);
        const recipes = booted.app.get(RecipesService);
        let writer: Promise<unknown> = Promise.reject(new Error('the save never reached the create path'));
        let thrown: unknown;

        writer.catch(() => undefined);

        const advance = composeAdvance(booted.app, db, async (...args) => {
            let release: () => void = () => undefined;
            const held = new Promise<void>((resolve) => {
                release = resolve;
            });

            writer = otherDb.transaction(async (tx) => {
                const backend = await tx.execute<{ pid: number }>(sql`SELECT pg_backend_pid() AS pid`);

                await first(tx);
                release();
                await untilBlocking(pool, backend.rows.at(0)?.pid);
                await second(tx);
            });
            writer.catch(() => {
                release();
            });
            await held;

            return recipes.create(...args).catch((error: unknown) => {
                thrown = error;
                throw error;
            });
        });

        await advance.advance(
            makePrincipal({ userId: cook }),
            CallerToken.fromAuthorizationHeader(bearerFor(cook)),
            importId,
        );

        await writer;

        return thrown;
    }

    const recipeCount = async (cook: string) =>
        (await pool.query(`SELECT 1 FROM recipes WHERE owner_id = $1`, [cook])).rowCount;

    it('⛔ saves beside a paste transaction that holds the header and then takes the slot lock', async () => {
        const db = createRecipeDrizzle(pool);
        const importId = await readyImport(db, PASTE_COOK);

        await expect(
            saveAgainst(
                db,
                PASTE_COOK,
                importId,
                (tx) => lockImportHeader(tx, importId),
                (tx) => new PrivateSlotsDal().lockAndCount(tx, PASTE_COOK),
            ),
        ).resolves.toBeUndefined();

        // The save swallows its own failure, so the row is the witness that it was not the one PostgreSQL ended.
        const item = await pool.query<{ saved: boolean; save_failures: number }>(
            `SELECT saved_at IS NOT NULL AS saved, save_failures FROM recipe_import_items WHERE import_id = $1`,
            [importId],
        );

        expect(item.rows).toStrictEqual([{ saved: true, save_failures: 0 }]);
        expect(await recipeCount(PASTE_COOK)).toBe(1);
    });

    it('⛔ waits for an account erasure at the byline, holding nothing the erasure then needs', async () => {
        const db = createRecipeDrizzle(pool);
        const importId = await readyImport(db, ERASED_COOK);

        await db.insert(authorHandles).values({
            userId: ERASED_COOK,
            displayName: 'Erased Cook',
            sourceTimestamp: new Date(),
        });

        await expect(
            saveAgainst(
                db,
                ERASED_COOK,
                importId,
                (tx) =>
                    tx
                        .select({ userId: authorHandles.userId })
                        .from(authorHandles)
                        .where(eq(authorHandles.userId, ERASED_COOK))
                        .for('update'),
                (tx) => tx.delete(recipeImports).where(eq(recipeImports.id, importId)),
            ),
        ).resolves.toMatchObject({ cause: { constraint: 'ingredients_import_line_id_fkey' } });

        expect(await recipeCount(ERASED_COOK)).toBe(0);
    });
});
