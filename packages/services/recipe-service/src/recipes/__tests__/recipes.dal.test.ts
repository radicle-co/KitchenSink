/**
 * T024-test — unit tests for {@link RecipesDal}.
 *
 * The DAL is exercised over a hand-rolled fake Drizzle client: every builder method is chainable and
 * each `await`ed chain shifts one preconfigured result off a FIFO queue, while `.values()` / `.set()`
 * arguments are recorded for assertion. This pins the DAL's real logic — 1-based step numbering, the
 * `deleted_at IS NULL` + owner filtering, pagination offset math, the `current_version` bump, step
 * replacement on update, and the soft-delete boolean — without a database (that path is covered by the
 * integration specs).
 */
import { describe, it, expect, beforeEach } from 'vitest';

import { PRIVATE_ONLY_SOURCE_KEYS_JSON } from '@kitchensink/recipe-core';

import { UnmappedOriginError } from '@kitchensink/recipe-core/recipe-state';

import { RecipesDal } from '../dal/recipes.dal.js';
import type { RecipeDrizzle } from '../../database/client.js';
import type { RecipeTx } from '../../database/unitOfWork.js';
import { selectedSql } from '../../__testing__/selectedSql.js';
import { statements } from '../../__testing__/statements.js';
import { makeFakeDrizzle, type FakeDrizzle } from '../../__testing__/makeFakeDrizzle.js';
import { makeRecipeRow, makeRecipeStepRow } from '../../__fixtures__/index.js';

/** A chainable, thenable query stub: builder methods return `this`; awaiting shifts one queued result. */
type FakeControl = FakeDrizzle<RecipeDrizzle>;

const createFakeDb = (): FakeControl => makeFakeDrizzle<RecipeDrizzle>();

/** All recorded `values(...)` argument payloads, in call order. */
function valuesPayloads(control: FakeControl): unknown[] {
    return control.calls.filter((call) => call.method === 'values').map((call) => call.args[0]);
}

describe('RecipesDal.create', () => {
    let control: FakeControl;
    let dal: RecipesDal;

    beforeEach(() => {
        control = createFakeDb();
        dal = new RecipesDal(control.db);
    });

    it('inserts the recipe row then its steps with 1-based stepNumbers, returning the aggregate', async () => {
        const recipeRow = makeRecipeRow({ id: 'r-1', ownerId: 'owner-1' });
        const stepRows = [
            makeRecipeStepRow({ recipeId: 'r-1', stepNumber: 1, instruction: 'Chop' }),
            makeRecipeStepRow({ recipeId: 'r-1', stepNumber: 2, instruction: 'Cook' }),
        ];
        // create: insert recipe → insert steps → (junction) delete existing links (empty set → no insert).
        control.enqueue([recipeRow], stepRows, undefined);

        const result = await dal.create({
            ownerId: 'owner-1',
            title: 'Soup',
            visibility: 'public',
            servings: 2,
            prepTimeMinutes: 5,
            cookTimeMinutes: 10,
            totalTimeMinutes: 15,
            tags: ['dinner'],
            dietaryFlags: [],
            ingredientNamesText: 'onion carrot',
            ingredients: [],
            steps: [{ instruction: 'Chop' }, { instruction: 'Cook', timerSeconds: 600 }],
        });

        expect(result).toEqual({ recipe: recipeRow, steps: stepRows, ingredients: [] });

        const payloads = valuesPayloads(control);
        expect(payloads[0]).toMatchObject({ ownerId: 'owner-1', title: 'Soup', ingredientNamesText: 'onion carrot' });

        const stepValues = payloads[1] as { stepNumber: number; instruction: string; timerSeconds: number | null }[];
        expect(stepValues).toEqual([
            { recipeId: 'r-1', stepNumber: 1, instruction: 'Chop', timerSeconds: null },
            { recipeId: 'r-1', stepNumber: 2, instruction: 'Cook', timerSeconds: 600 },
        ]);
    });
});

describe('RecipesDal.create — difficulty (FR-001b)', () => {
    let control: FakeControl;
    let dal: RecipesDal;

    beforeEach(() => {
        control = createFakeDb();
        dal = new RecipesDal(control.db);
    });

    const baseCreate = {
        ownerId: 'owner-1',
        title: 'Soup',
        visibility: 'public' as const,
        servings: 2,
        prepTimeMinutes: 5,
        cookTimeMinutes: 10,
        totalTimeMinutes: 15,
        tags: [],
        dietaryFlags: [],
        ingredientNamesText: '',
        ingredients: [],
        steps: [],
    };

    it('persists a stated difficulty on the inserted row', async () => {
        control.enqueue([makeRecipeRow({ id: 'r-1', difficulty: 'hard' })], [], undefined);

        await dal.create({ ...baseCreate, difficulty: 'hard' });

        expect(valuesPayloads(control)[0]).toMatchObject({ difficulty: 'hard' });
    });

    it('OMITS the difficulty column when the author stated none (stays NULL, never a default)', async () => {
        control.enqueue([makeRecipeRow({ id: 'r-1' })], [], undefined);

        await dal.create(baseCreate);

        // The insert payload must not carry a `difficulty` key — the column default (NULL) applies.
        expect(valuesPayloads(control)[0]).not.toHaveProperty('difficulty');
    });
});

describe('RecipesDal.update — difficulty three-state (FR-001b)', () => {
    let control: FakeControl;
    let dal: RecipesDal;

    beforeEach(() => {
        control = createFakeDb();
        dal = new RecipesDal(control.db);
    });

    /** The recorded `set(...)` payload from the UPDATE. */
    function setPayload(): Record<string, unknown> {
        const setCall = control.calls.find((call) => call.method === 'set');

        return setCall?.args[0] as Record<string, unknown>;
    }

    it('SETS the column when a value is provided', async () => {
        control.enqueue([makeRecipeRow({ id: 'r-1', currentVersion: 2, difficulty: 'easy' })], []);

        await dal.update('r-1', { expectedVersion: 1, difficulty: 'easy' });

        expect(setPayload()).toHaveProperty('difficulty', 'easy');
    });

    it('CLEARS the column (writes null) when difficulty is explicit null', async () => {
        control.enqueue([makeRecipeRow({ id: 'r-1', currentVersion: 2 })], []);

        await dal.update('r-1', { expectedVersion: 1, difficulty: null });

        // The mutation-critical half: `null` MUST be written through as a real NULL clear.
        expect(setPayload()).toHaveProperty('difficulty', null);
    });

    it('LEAVES the column untouched (omits the key) when difficulty is absent', async () => {
        control.enqueue([makeRecipeRow({ id: 'r-1', currentVersion: 2 })], []);

        await dal.update('r-1', { expectedVersion: 1, title: 'Renamed' });

        // The other mutation-critical half: an absent difficulty must NOT appear in the SET payload — a
        // `difficulty` key here would clear it on EVERY partial update. Together with the null test above,
        // this proves the DAL keeps "clear" (null) and "leave unchanged" (absent) genuinely distinct.
        expect(setPayload()).not.toHaveProperty('difficulty');
    });
});

describe('RecipesDal.findById', () => {
    it('returns the aggregate for an active recipe', async () => {
        const control = createFakeDb();
        const dal = new RecipesDal(control.db);
        const recipeRow = makeRecipeRow({ id: 'r-9' });
        const stepRows = [makeRecipeStepRow({ recipeId: 'r-9' })];
        // findById: select recipe → load steps → load ingredient links (empty here).
        control.enqueue([recipeRow], stepRows, []);

        const result = await dal.findById('r-9');

        expect(result).toEqual({ recipe: recipeRow, steps: stepRows, ingredients: [] });
    });

    it('returns undefined when no active recipe matches', async () => {
        const control = createFakeDb();
        const dal = new RecipesDal(control.db);
        control.enqueue([]);

        expect(await dal.findById('missing')).toBeUndefined();
    });
});

describe('RecipesDal.findAll', () => {
    it('applies the pagination offset, returns the total, and loads NO steps and NO lines', async () => {
        const control = createFakeDb();
        const dal = new RecipesDal(control.db);
        const rowA = makeRecipeRow({ id: 'a' });
        const rowB = makeRecipeRow({ id: 'b' });
        // findAll: select page → count. The cover keys come from one raw query, which the fake answers with none.
        control.enqueue(
            [
                { ...rowA, ownerHeldFromReaders: true, hasCookSourceEvidence: false },
                { ...rowB, ownerHeldFromReaders: false, hasCookSourceEvidence: true },
            ],
            [{ count: 7 }],
        );

        const result = await dal.findAll({ ownerId: 'owner-1', page: 2, pageSize: 2, sortBy: 'updatedAt' });

        expect(result.total).toBe(7);
        // ⛔ The list item carries neither steps nor lines (plan 002): a line's name costs a food call, so loading
        // lines for a list would pay for fields no client receives.
        // The page is asked once which recipes hold a private food; the fake answers none (ADR-0029 section 4).
        expect(result.rows).toStrictEqual([
            { recipe: rowA, ownerHeldFromReaders: true, hasCookSourceEvidence: false, holdsPrivateFood: false },
            { recipe: rowB, ownerHeldFromReaders: false, hasCookSourceEvidence: true, holdsPrivateFood: false },
        ]);
        expect(control.calls.filter((call) => call.method === 'select')).toHaveLength(2);

        const offsetCall = control.calls.find((call) => call.method === 'offset');
        expect(offsetCall?.args[0]).toBe(2); // (page 2 - 1) * pageSize 2
    });
});

describe('RecipesDal.findAll: the owner-only hidden facts (hiddenViews U2)', () => {
    it('selects the read rule and the cook-evidence term with the page, and keeps them OFF the recipe row', async () => {
        const control = createFakeDb();
        const dal = new RecipesDal(control.db);
        const row = makeRecipeRow({ id: 'held' });
        control.enqueue([{ ...row, ownerHeldFromReaders: true, hasCookSourceEvidence: true }], [{ count: 1 }]);

        const { rows } = await dal.findAll({ ownerId: 'owner-1', page: 1, pageSize: 20, sortBy: 'updatedAt' });

        // The exact fragments, owner-gated: a hard-coded or ungated select fails here.
        expect(selectedSql(control.calls, 'ownerHeldFromReaders').sql).toMatch(
            /^\(case when "recipes"\."owner_id" = \$1 then recipe_held_from_readers\("recipes", \$2::jsonb\) else false end\)$/,
        );
        expect(selectedSql(control.calls, 'hasCookSourceEvidence').sql).toContain('recipe_has_cook_source_evidence');
        expect(rows[0]).toMatchObject({ ownerHeldFromReaders: true, hasCookSourceEvidence: true });
        expect(rows[0].recipe).toStrictEqual(row);
    });
});

describe('RecipesDal.findAll: why a recipe cannot stay public (ERASELIST 2A)', () => {
    it('asks one query for the page, by the database rule, and keeps a word only where there is one', async () => {
        const control = makeFakeDrizzle<RecipeDrizzle>({
            executeRows: () => [
                { id: 'a', holds: true, reason: 'privateFood' },
                { id: 'b', holds: false, reason: null },
            ],
        });
        const dal = new RecipesDal(control.db);
        control.enqueue(
            ['a', 'b'].map((id) => ({
                ...makeRecipeRow({ id }),
                ownerHeldFromReaders: false,
                hasCookSourceEvidence: false,
            })),
            [{ count: 2 }],
        );

        const { rows } = await dal.findAll({ ownerId: 'owner-1', page: 1, pageSize: 20, sortBy: 'updatedAt' });

        expect(rows.map((row) => [row.holdsPrivateFood, row.notKeepableReason])).toStrictEqual([
            [true, 'privateFood'],
            [false, undefined],
        ]);
        expect(rows[1]).not.toHaveProperty('notKeepableReason');

        const asked = statements(control).filter(({ text }) => text.includes('recipe_not_keepable_reason'));

        expect(asked).toStrictEqual([
            {
                text: 'SELECT id, recipe_holds_private_food(id) AS holds, recipe_not_keepable_reason(recipes, $1::jsonb) AS reason FROM recipes WHERE id = ANY($2::uuid[])',
                params: [PRIVATE_ONLY_SOURCE_KEYS_JSON, ['a', 'b']],
            },
        ]);
    });

    it('asks nothing for an empty page', async () => {
        const control = makeFakeDrizzle<RecipeDrizzle>();
        const dal = new RecipesDal(control.db);
        control.enqueue([], [{ count: 0 }]);

        const { rows } = await dal.findAll({ ownerId: 'owner-1', page: 1, pageSize: 20, sortBy: 'updatedAt' });

        expect(rows).toStrictEqual([]);

        expect(statements(control).filter(({ text }) => text.includes('recipe_not_keepable_reason'))).toStrictEqual([]);
    });
});

describe('RecipesDal.findOwnerHiddenFacts', () => {
    it('reads the two facts for one active recipe by the database rule', async () => {
        const control = createFakeDb();
        const dal = new RecipesDal(control.db);
        control.enqueue([{ ownerHeldFromReaders: true, hasCookSourceEvidence: false }]);

        await expect(dal.findOwnerHiddenFacts('r-1', 'owner-1')).resolves.toStrictEqual({
            ownerHeldFromReaders: true,
            hasCookSourceEvidence: false,
        });

        expect(selectedSql(control.calls, 'ownerHeldFromReaders').params).toContain('owner-1');
        expect(selectedSql(control.calls, 'hasCookSourceEvidence').sql).toContain('recipe_has_cook_source_evidence');
    });

    it('answers undefined for a recipe that is missing or deleted', async () => {
        const control = createFakeDb();
        const dal = new RecipesDal(control.db);
        control.enqueue([]);

        await expect(dal.findOwnerHiddenFacts('gone', 'owner-1')).resolves.toBeUndefined();
    });
});

describe('RecipesDal.update', () => {
    it('bumps current_version and replaces steps when steps are provided', async () => {
        const control = createFakeDb();
        const dal = new RecipesDal(control.db);
        const updatedRow = makeRecipeRow({ id: 'r-1', currentVersion: 2 });
        const newSteps = [makeRecipeStepRow({ recipeId: 'r-1', stepNumber: 1, instruction: 'New' })];
        // update.returning → deleteSteps → insertSteps.returning → (no ingredients patch) load links.
        control.enqueue([updatedRow], undefined, newSteps, []);

        const result = await dal.update('r-1', {
            expectedVersion: 1,
            title: 'Renamed',
            steps: [{ instruction: 'New' }],
        });

        expect(result).toEqual({ recipe: updatedRow, steps: newSteps, ingredients: [] });

        const setCall = control.calls.find((call) => call.method === 'set');
        const setArg = setCall?.args[0] as Record<string, unknown>;
        expect(setArg).toHaveProperty('title', 'Renamed');
        expect(setArg).toHaveProperty('currentVersion'); // SQL increment expression present
        expect(control.calls.some((call) => call.method === 'delete')).toBe(true);
    });

    it('returns undefined when the active row is gone', async () => {
        const control = createFakeDb();
        const dal = new RecipesDal(control.db);
        control.enqueue([]);

        expect(await dal.update('missing', { expectedVersion: 1, title: 'x' })).toBeUndefined();
    });
});

describe('RecipesDal.softDelete', () => {
    it('returns true when a row was tombstoned', async () => {
        const control = createFakeDb();
        const dal = new RecipesDal(control.db);
        control.enqueue([{ id: 'r-1' }]);

        expect(await dal.softDelete('r-1')).toBe(true);
    });

    it('returns false when nothing matched', async () => {
        const control = createFakeDb();
        const dal = new RecipesDal(control.db);
        control.enqueue([]);

        expect(await dal.softDelete('missing')).toBe(false);
    });
});

describe('RecipesDal writes and reads the source through origin (0103, ADR-0104)', () => {
    let control: FakeControl;
    let dal: RecipesDal;

    beforeEach(() => {
        control = createFakeDb();
        dal = new RecipesDal(control.db);
    });

    const baseCreate = {
        ownerId: 'owner-1',
        title: 'Soup',
        visibility: 'public' as const,
        servings: 2,
        prepTimeMinutes: 5,
        cookTimeMinutes: 10,
        totalTimeMinutes: 15,
        tags: [],
        dietaryFlags: [],
        ingredientNamesText: '',
        ingredients: [],
        steps: [],
    };
    const TRIPLE_KEYS = ['sourceType', 'sourceKind', 'statementKind'] as const;

    function setPayload(): Record<string, unknown> {
        return control.calls.find((call) => call.method === 'set')?.args[0] as Record<string, unknown>;
    }

    it('create writes origin and never names the triple', async () => {
        control.enqueue([makeRecipeRow({ id: 'r-1' })], [], undefined);

        await dal.create({
            ...baseCreate,
            sourceType: 'imported_public',
            sourceKind: 'public_web',
            statementKind: 'source',
            sourceUrl: 'https://example.com/r',
        });

        const payload = valuesPayloads(control)[0];

        expect(payload).toMatchObject({ origin: 'webPage', sourceUrl: 'https://example.com/r' });

        for (const key of TRIPLE_KEYS) {
            expect(payload).not.toHaveProperty(key);
        }
    });

    it('create fills the parts the caller left out as the old column defaults did', async () => {
        control.enqueue([makeRecipeRow({ id: 'r-1' })], [], undefined);

        await dal.create({ ...baseCreate, sourceType: 'imported_public' });

        expect(valuesPayloads(control)[0]).toMatchObject({ origin: 'publicDomain' });
    });

    it('create names no origin when the caller names no part of the source (the column default applies)', async () => {
        control.enqueue([makeRecipeRow({ id: 'r-1' })], [], undefined);

        await dal.create(baseCreate);

        expect(valuesPayloads(control)[0]).not.toHaveProperty('origin');
    });

    it('create with only a statement kind stores that statement over the user_created default', async () => {
        control.enqueue([makeRecipeRow({ id: 'r-1' })], [], undefined);

        await dal.create({ ...baseCreate, statementKind: 'authored' });

        expect(valuesPayloads(control)[0]).toMatchObject({ origin: 'own' });
    });

    it('create with only a source kind refuses it: user_created never carries one', async () => {
        await expect(dal.create({ ...baseCreate, sourceKind: 'book' })).rejects.toThrow(UnmappedOriginError);
    });

    it('setVisibility writes the stated provenance through origin and names no triple column', async () => {
        control.enqueue([makeRecipeRow({ id: 'r-1' })], [], []);

        await control.db.transaction((tx) =>
            dal.setVisibility('r-1', 'private', tx, {
                sourceType: 'imported_physical',
                sourceKind: 'book',
                statementKind: 'source',
                sourceUrl: null,
                sourceAttribution: 'A cookbook',
            }),
        );

        expect(setPayload()).toMatchObject({ origin: 'book', visibility: 'private', sourceAttribution: 'A cookbook' });

        for (const key of TRIPLE_KEYS) {
            expect(setPayload()).not.toHaveProperty(key);
        }
    });

    it('create refuses a source shape no origin stores, instead of guessing', async () => {
        await expect(dal.create({ ...baseCreate, sourceType: 'imported_physical' })).rejects.toThrow(
            UnmappedOriginError,
        );
    });

    it('update replaces the source through origin and keeps the link and the attribution', async () => {
        control.enqueue([makeRecipeRow({ id: 'r-1', currentVersion: 2 })], []);

        await dal.update('r-1', {
            expectedVersion: 1,
            provenance: {
                sourceType: 'imported_physical',
                sourceKind: 'book',
                statementKind: 'source',
                sourceUrl: null,
                sourceAttribution: 'A cookbook',
            },
        });

        expect(setPayload()).toMatchObject({ origin: 'book', sourceUrl: null, sourceAttribution: 'A cookbook' });

        for (const key of TRIPLE_KEYS) {
            expect(setPayload()).not.toHaveProperty(key);
        }
    });

    it('writes a clone of a recipe with a source record with no stated source, the record and the credit', async () => {
        control.enqueue([makeRecipeRow()], [], undefined);

        await dal.create({
            ...baseCreate,
            sourceType: 'imported_public',
            sourceKind: 'public_web',
            record: { sourceRecordId: 'rec-1', publicCredit: 'paid' },
        });

        const values = valuesPayloads(control)[0];
        expect(values).toMatchObject({ origin: 'unstated', sourceRecordId: 'rec-1', publicCredit: 'paid' });
        expect(values).not.toHaveProperty('sourcePageKey');
        expect(values).not.toHaveProperty('engineVersion');
        expect(values).not.toHaveProperty('wordingHold');
    });

    it('lockSlotFacts hands on the stored origin and source record for the copy guard', async () => {
        control.enqueue([{ origin: 'unstated', sourceRecordId: 'rec-1', visibility: 'private' }]);

        const facts = await dal.lockSlotFacts(control.db as unknown as RecipeTx, 'r-1');

        expect(facts?.record).toEqual({ origin: 'unstated', sourceRecordId: 'rec-1' });
    });

    it('lockSlotFacts decodes the stored origin, whatever the deprecated triple says', async () => {
        control.enqueue([
            {
                visibility: 'private',
                status: 'draft',
                origin: 'webPage',
                sourceType: 'user_created',
                sourceKind: null,
                statementKind: null,
                contentPastedAt: null,
                clonedFromId: null,
                sourceAttribution: null,
                sourceUrl: 'https://example.com/r',
                sourceConfirmedAt: null,
                sourceCorrectionHold: false,
            },
        ]);

        const facts = await dal.lockSlotFacts(control.db as unknown as RecipeTx, 'r-1');

        expect(facts).toMatchObject({
            sourceType: 'imported_public',
            sourceKind: 'public_web',
            statementKind: 'source',
        });
        expect(facts).not.toHaveProperty('origin');
    });
});
