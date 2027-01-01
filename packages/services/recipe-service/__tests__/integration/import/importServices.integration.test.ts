/**
 * The bulk import's services wired by Nest's real injector, with every store and outside collaborator MOCKED
 * (`docs/CODING_STANDARDS.md` §7.1a), and every answer parsed against the PUBLISHED contract (`@kitchensink/schema-recipe`)
 * the way an installed client parses it.
 *
 * The route (controller, module, DTOs) lands in its own slice, so this tier crosses the seams that exist now:
 *
 *  - **The injector.** The five import providers resolve every token they ask for: a wrong token, a missing `@Inject`, or a
 *    constructor that grew a parameter fails `compile()` here, which no unit test can see.
 *  - **The wire shape across real collaborators.** The step goes through the REAL `ImportLineView` and the REAL paste
 *    projection (`projectMatch`), so the line the wizard receives is what the published schema accepts, including the row the
 *    import saves (migration 0074: name, shown words, note) and a review the spend ceiling refused this month
 *    (`reviewBudgetSpent`, owner ruling 2026-10-26).
 *  - **The allowance asks one flat limit.** The view reads the ledger through `stateOf(db, user, holder)`, and the holder carries the plan and the principal kind (never a channel): every channel's rows count.
 *  - **What the save needs holds an item, through every service at once** (ADR-0072 §3 as amended 2026-11-11). An advance
 *    holds an item whose file states no cuisine, servings or times and never calls the create path, the view names
 *    `needsCuisine`, `needsServings` or `needsTimes` in a shape the published contract accepts, the step shows each as `null`,
 *    and the cook's choice reaches the item and releases the hold: the same item then saves with exactly those values.
 *  - **A recipe with no ingredient line or no step is REFUSED** (owner ruling 2026-11-11): the view names `noIngredients` or
 *    `noSteps`, counts it under `refused`, and an advance does not save it.
 *
 * Whether the DATABASE keeps the claims right is the LOCAL e2e tier's (`tests/e2e/import/`).
 */
import 'reflect-metadata';

import type { Provider } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sourceLockOf } from '@kitchensink/recipe-core';
import { importStepResponseSchema, importViewSchema } from '@kitchensink/schema-recipe';

import { resolveStatementProvenance } from '../../../src/recipes/domain/provenancePolicy.js';

import { CallerToken } from '../../../src/auth/CallerToken.js';
import { ImportAllowanceDal } from '../../../src/common/dal/importAllowance.dal.js';
import { DrizzleProvider } from '../../../src/database/database.module.js';
import { FoodCatalogGateway } from '../../../src/ingredients/foodCatalog.gateway.js';
import { FoodServiceClients } from '../../../src/ingredients/FoodServiceClients.factory.js';
import { IngredientResolutionsDal } from '../../../src/ingredients/resolution/ingredientResolutions.dal.js';
import { FoodLookupsDal } from '../../../src/ingredients/dal/foodLookups.dal.js';
import { FoodRefsGateway } from '../../../src/ingredients/foodRefs.gateway.js';
import { IngredientsService } from '../../../src/ingredients/ingredients.service.js';
import { makeUnresolvedArm } from '../../../src/ingredients/__fixtures__/foodLookups.fixture.js';
import type { NewFailure } from '../../../src/ingredients/domain/failureOutcome.js';
import {
    IMPORT_ID,
    USER,
    makeHeader,
    makeItem,
    makeLine,
    makeListedItem,
    makePrincipal,
} from '../../../src/import/__fixtures__/importFixtures.js';
import { DEFAULT_IMPORT_ADVANCE_LIMITS } from '../../../src/import/domain/importLimits.js';
import { ImportService } from '../../../src/import/import.service.js';
import {
    IMPORT_ADVANCE_LIMITS,
    IMPORT_PASTE_MODE,
    PUBLIC_VERSIONS_OPEN,
    RECIPE_IMPORT_ITEMS_DAL,
    RECIPE_IMPORT_LINES_DAL,
    RECIPE_IMPORTS_DAL,
} from '../../../src/import/import.tokens.js';
import { ImportAdvanceService } from '../../../src/import/importAdvance.service.js';
import { ImportLineView } from '../../../src/import/importLineView.js';
import { ImportStepService } from '../../../src/import/importStep.service.js';
import { ImportViewBuilder } from '../../../src/import/importView.builder.js';
import { ItemOffers } from '../../../src/import/publicVersion/itemOffers.js';
import { PRIVATE_SLOTS, type PrivateSlotsPort } from '../../../src/import/privateSlots.port.js';
import {
    FREE_PRIVATE_SLOT_LIMIT,
    hasFreePrivateSlot,
    privateSlotAllowanceOf,
} from '../../../src/recipes/domain/privateSlotPolicy.js';
import { UNLIMITED_PRIVATE_SLOTS } from '../../../src/import/__fixtures__/importFixtures.js';
import { IngredientRebindService } from '../../../src/recipes/ingredientRebind.service.js';
import { MatchProposalService, PARSE_JOB_MATCHES_DAL } from '../../../src/recipes/matchProposal.service.js';
import { ParseJobsService } from '../../../src/recipes/parseJobs.service.js';
import { RecipesService } from '../../../src/recipes/recipes.service.js';
import { CURATION_DISAGREEMENT_SINK } from '../../../src/recipes/parseJobMatchView.js';
import { RECIPE_LINE_VERIFICATIONS_DAL } from '../../../src/recipes/recipes.tokens.js';

/** A deadline that never fires: every read on the import side takes one (ADR-0072 §2). */
const DEADLINE = new AbortController().signal;

const CALLER = CallerToken.fromAuthorizationHeader('Bearer cook-token');
const COOK = makePrincipal();
const DB = { marker: 'the drizzle client' };
const ALLOWANCE = { limit: 1000, used: 3, resetsAt: '2026-10-27T12:00:00.000Z' };

const imports = {
    insertHeader: vi.fn(),
    findHeader: vi.fn(),
    listHeaders: vi.fn(),
    deleteHeader: vi.fn(),
    touch: vi.fn(),
    moveCursor: vi.fn(),
    closeReview: vi.fn(),
    countsByStage: vi.fn(),
    verdictFingerprint: vi.fn(),
    countUnsavedPrivate: vi.fn(),
};
const items = {
    upsertItems: vi.fn(),
    recordChoices: vi.fn(),
    recordChoicesBatch: vi.fn(),
    findPage: vi.fn(),
    findItem: vi.fn(),
    payUnpaid: vi.fn(),
    findNeedingJob: vi.fn(),
    findParsing: vi.fn(),
    findSaveCandidates: vi.fn(),
    deferItem: vi.fn(),
    holdItem: vi.fn(),
};
const lines = {
    findForItem: vi.fn(),
    findLinkedForItem: vi.fn(),
    findLine: vi.fn(),
    recordPick: vi.fn(),
    findLinkedIngredient: vi.fn(),
    listFlaggable: vi.fn(),
    listToCheck: vi.fn(),
    countToCheck: vi.fn(),
    setSavedKeys: vi.fn(),
    claimCurationReport: vi.fn(),
};
const curationSink = vi.fn();
const allowance = { stateOf: vi.fn(), admit: vi.fn() };
const recipes = { create: vi.fn() };
const verdicts = { findBandsByKeys: vi.fn(), findExhaustedKeys: vi.fn(), findBudgetSpentKeys: vi.fn() };
const refs = { resolve: vi.fn() };

const declareOnce = vi.fn((failure: NewFailure) => Promise.resolve(makeUnresolvedArm({ failure })));

/** The stubbed declaration every save test but the whole-line one uses. */
const STUBBED_INGREDIENTS: Provider[] = [
    {
        provide: IngredientsService,
        useValue: { addByRef: vi.fn(), createFreeformOnce: vi.fn(() => Promise.resolve({ id: 'I-free' })) },
    },
];

/** The REAL declaring path: `IngredientsService` over the mocked bindings store. */
const REAL_INGREDIENTS: Provider[] = [
    { provide: FoodServiceClients, useValue: {} },
    { provide: FoodCatalogGateway, useValue: {} },
    { provide: IngredientResolutionsDal, useValue: {} },
    {
        provide: IngredientsService,
        inject: [FoodLookupsDal, FoodServiceClients, FoodCatalogGateway, FoodRefsGateway, IngredientResolutionsDal],
        useFactory: (
            lookups: FoodLookupsDal,
            clients: FoodServiceClients,
            catalog: FoodCatalogGateway,
            foodRefs: FoodRefsGateway,
            resolutions: IngredientResolutionsDal,
        ) => new IngredientsService(lookups, clients, catalog, foodRefs, [], resolutions),
    },
];

async function compile(slots: PrivateSlotsPort = UNLIMITED_PRIVATE_SLOTS, ingredients = STUBBED_INGREDIENTS) {
    const module = await Test.createTestingModule({
        providers: [
            ImportViewBuilder,
            ItemOffers,
            { provide: PUBLIC_VERSIONS_OPEN, useValue: false },
            ImportLineView,
            ImportService,
            ImportStepService,
            ImportAdvanceService,
            { provide: RECIPE_IMPORTS_DAL, useValue: imports },
            { provide: RECIPE_IMPORT_ITEMS_DAL, useValue: items },
            { provide: RECIPE_IMPORT_LINES_DAL, useValue: lines },
            { provide: ImportAllowanceDal, useValue: allowance },
            { provide: DrizzleProvider, useValue: DB },
            { provide: IMPORT_PASTE_MODE, useValue: 'closed' },
            { provide: PRIVATE_SLOTS, useValue: slots },
            { provide: IMPORT_ADVANCE_LIMITS, useValue: DEFAULT_IMPORT_ADVANCE_LIMITS },
            { provide: RECIPE_LINE_VERIFICATIONS_DAL, useValue: verdicts },
            { provide: CURATION_DISAGREEMENT_SINK, useValue: curationSink },
            { provide: FoodRefsGateway, useValue: refs },
            { provide: FoodLookupsDal, useValue: { findByIds: vi.fn(() => Promise.resolve(new Map())), declareOnce } },
            { provide: ParseJobsService, useValue: { createPrepaid: vi.fn(), retry: vi.fn() } },
            { provide: PARSE_JOB_MATCHES_DAL, useValue: { findForJob: vi.fn(async () => []) } },
            { provide: MatchProposalService, useValue: { proposeForJobs: vi.fn() } },
            ...ingredients,
            { provide: RecipesService, useValue: recipes },
            { provide: IngredientRebindService, useValue: { rebind: vi.fn() } },
        ],
    }).compile();

    return {
        service: module.get(ImportService),
        steps: module.get(ImportStepService),
        advancer: module.get(ImportAdvanceService),
    };
}

beforeEach(() => {
    for (const double of [imports, items, lines, allowance, verdicts, refs, recipes]) {
        for (const fn of Object.values(double)) {
            fn.mockReset();
        }
    }

    const header = makeHeader({ visibility: 'private' });

    imports.findHeader.mockResolvedValue(header);
    imports.countsByStage.mockResolvedValue({ total: 1, received: 0, parsing: 0, matched: 1, saved: 0, refused: 0 });
    imports.verdictFingerprint.mockResolvedValue({ count: 0, latest: null });
    imports.countUnsavedPrivate.mockResolvedValue(0);
    items.findPage.mockResolvedValue([makeListedItem({ stage: 'matched', matchedAt: new Date() })]);
    items.findItem.mockResolvedValue(makeItem({ stage: 'matched', matchedAt: new Date() }));
    items.payUnpaid.mockResolvedValue({ kind: 'nothing' });
    items.findNeedingJob.mockResolvedValue([]);
    items.findParsing.mockResolvedValue([]);
    items.findSaveCandidates.mockResolvedValue([]);
    items.holdItem.mockResolvedValue(true);
    lines.findLinkedForItem.mockResolvedValue(new Map());
    allowance.stateOf.mockResolvedValue(ALLOWANCE);
    verdicts.findBandsByKeys.mockResolvedValue(new Map());
    verdicts.findExhaustedKeys.mockResolvedValue(new Set());
    verdicts.findBudgetSpentKeys.mockResolvedValue(new Set());
    refs.resolve.mockImplementation(async (_caller: unknown, asked: readonly { kind: string; id: string }[]) => ({
        answers: new Map(
            asked.map((ref) => [
                `${ref.kind}:${ref.id}`,
                { outcome: 'found', name: 'Whole milk', status: 'RESOLVED', isPrivate: false, rootId: ref.id },
            ]),
        ),
        degraded: false,
    }));
});

describe('the import services under the real injector', () => {
    it('resolves every provider the five services ask for', async () => {
        const { service, steps, advancer } = await compile();

        expect([service, steps, advancer].every((resolved) => resolved !== undefined)).toBe(true);
    });

    // Rewritten 2026-11-11: it pinned ONE flat limit. Bulk is 200 a day on Free and 1,000 on a paid plan (owner ruling), so
    // the view reads the allowance under the caller's plan.
    it('a view parses against the published contract, and its allowance is read under the caller’s plan', async () => {
        const { service } = await compile();
        const view = await service.getView(COOK, IMPORT_ID, {});

        expect(importViewSchema.parse(view)).toEqual(view);
        expect(view.allowance).toEqual(ALLOWANCE);
        expect(allowance.stateOf).toHaveBeenCalledWith(DB, USER, {
            isPremium: false,
            principalKind: 'real',
        });

        await service.getView(makePrincipal({ roles: ['vip'] }), IMPORT_ID, {});

        expect(allowance.stateOf).toHaveBeenLastCalledWith(DB, USER, {
            isPremium: true,
            principalKind: 'real',
        });
    });

    it('an advance with nothing to do answers the view, which parses', async () => {
        const { advancer } = await compile();
        const view = await advancer.advance(COOK, CALLER, IMPORT_ID);

        expect(importViewSchema.parse(view)).toEqual(view);
        expect(items.payUnpaid).toHaveBeenCalledWith(USER, IMPORT_ID, {
            limit: DEFAULT_IMPORT_ADVANCE_LIMITS.payBatch,
            isPremium: false,
            principalKind: 'real',
        });
        // ADR-0072 §9's purge clock moves on every advance, through the real injector's wiring.
        expect(imports.touch).toHaveBeenCalledWith(IMPORT_ID);
    });

    it('⛔ the step carries the row the import saves through the real line view, and parses', async () => {
        lines.findForItem.mockResolvedValue([
            makeLine({
                id: 'L0',
                phrase: '9 inch pie pastry',
                name: 'pie pastry',
                displayText: 'my pie pastry',
                note: '9 inch',
                unit: '',
                quantity: '1',
            }),
        ]);
        const { steps } = await compile();
        const step = await steps.step(COOK, CALLER, IMPORT_ID, 0, DEADLINE);

        expect(importStepResponseSchema.parse(step)).toEqual(step);
        expect(step.lines[0]).toMatchObject({
            phrase: '9 inch pie pastry',
            name: 'pie pastry',
            displayText: 'my pie pastry',
            note: '9 inch',
            match: { proposed: { kind: 'root', id: 'F-whole', name: 'Whole milk' } },
        });
    });

    // Review item 5 on #220: one pipeline counts a curated contradiction seen through an import, through the real view.
    it('⛔ the wizard counts a curated contradiction once, through the lines store’s claim and the curation sink', async () => {
        lines.findForItem.mockResolvedValue([makeLine({ id: 'L0', matchedBy: 'curated', rung: null, margin: null })]);
        lines.claimCurationReport.mockResolvedValueOnce(true).mockResolvedValue(false);
        verdicts.findBandsByKeys.mockResolvedValue(
            new Map([
                [
                    'v1:proposal',
                    { band: 'contradicted', certainty: 'high', identityVerdict: 'disagree', aspects: ['identity'] },
                ],
            ]),
        );
        curationSink.mockReset();
        const { steps } = await compile();

        await steps.step(COOK, CALLER, IMPORT_ID, 0, DEADLINE);
        await steps.step(COOK, CALLER, IMPORT_ID, 0, DEADLINE);

        expect(lines.claimCurationReport).toHaveBeenCalledWith('L0', 'v1:proposal');
        expect(curationSink).toHaveBeenCalledExactlyOnceWith({ subject: `import ${IMPORT_ID}`, foodId: 'F-whole' });
    });

    it('⛔ a review the ceiling refused this month reaches the wizard as a choice with when it comes back, never "checking"', async () => {
        lines.findForItem.mockResolvedValue([makeLine({ id: 'L0' })]);
        verdicts.findBudgetSpentKeys.mockResolvedValue(new Set(['v1:proposal']));
        const { steps } = await compile();
        const step = await steps.step(COOK, CALLER, IMPORT_ID, 0, DEADLINE);

        expect(importStepResponseSchema.parse(step)).toEqual(step);
        expect(step.lines[0]?.match).toMatchObject({ state: 'needsChoice', reason: 'reviewBudgetSpent' });
        expect(step.lines[0]?.match).toHaveProperty('reviewResetsAt');
    });

    describe('⛔ what the save needs (ADR-0072 §3 as amended 2026-11-11)', () => {
        const noCuisine = makeItem({
            stage: 'matched',
            matchedAt: new Date(Date.now() - 60_000),
            allowanceSpentAt: new Date(),
            statementKind: 'authored',
            decisionRev: 4,
            payload: { title: 'Soup', ingredientLines: ['2 cups milk'], steps: [{ instruction: 'Heat.' }] },
        });

        it('an advance holds an item whose file states no cuisine: no create call, no deferral', async () => {
            items.findSaveCandidates.mockResolvedValue([noCuisine]);
            const { advancer } = await compile();

            await advancer.advance(COOK, CALLER, IMPORT_ID);

            expect(items.holdItem).toHaveBeenCalledWith(IMPORT_ID, 0, 4, { reason: 'item', cookKey: null });
            expect(recipes.create).not.toHaveBeenCalled();
            expect(items.deferItem).not.toHaveBeenCalled();
        });

        it('the view names the gap in a shape the published contract accepts', async () => {
            items.findPage.mockResolvedValue([
                makeListedItem({
                    stage: 'matched',
                    matchedAt: new Date(),
                    statementKind: 'authored',
                    saveFacts: {
                        file: {
                            cuisine: null,
                            servings: 4,
                            prepTimeMinutes: 1,
                            cookTimeMinutes: 1,
                            totalTimeMinutes: 2,
                        },
                        ingredientLineCount: 1,
                        stepCount: 1,
                    },
                }),
            ]);
            const { service } = await compile();
            const view = await service.getView(COOK, IMPORT_ID, {});

            expect(importViewSchema.parse(view)).toEqual(view);
            expect(view.items[0]?.issue).toEqual({ reason: 'needsCuisine' });
        });

        const filed = {
            title: 'Soup',
            cuisine: 'Thai',
            ingredientLines: ['2 cups milk'],
            steps: [{ instruction: 'Heat.' }],
        };
        const savable = (patch: Parameters<typeof makeItem>[0]) =>
            makeItem({
                stage: 'matched',
                matchedAt: new Date(Date.now() - 60_000),
                allowanceSpentAt: new Date(),
                statementKind: 'authored',
                decisionRev: 4,
                payload: filed,
                ...patch,
            });

        it('⛔ declares a name as a whole line only when the raw line became it, through the real declaring path', async () => {
            lines.findForItem.mockResolvedValue([
                makeLine({ id: 'L0', lineIndex: 0, foodIndex: 0, name: '' }),
                makeLine({ id: 'L1', lineIndex: 0, foodIndex: 1, name: 'cracked pepper' }),
            ]);
            items.findSaveCandidates.mockResolvedValue([
                savable({
                    servings: 4,
                    prepTimeMinutes: 1,
                    cookTimeMinutes: 1,
                    payload: { ...filed, ingredientLines: ['salt and pepper', 'FOR THE SAUCE'] },
                }),
            ]);
            declareOnce.mockClear();

            const { advancer } = await compile(UNLIMITED_PRIVATE_SLOTS, REAL_INGREDIENTS);
            await advancer.advance(COOK, CALLER, IMPORT_ID);

            expect(declareOnce.mock.calls.map(([failure]) => [failure.name, failure.isWholeLine])).toEqual([
                ['salt and pepper', true],
                ['cracked pepper', false],
                ['FOR THE SAUCE', true],
            ]);
        });

        it("⛔ an advance holds an item whose file states no servings or no times, and the cook's choices release it", async () => {
            lines.findForItem.mockResolvedValue([makeLine({ id: 'L0' })]);

            const { advancer } = await compile();

            for (const gap of [{}, { servings: 4 }]) {
                items.holdItem.mockClear();
                items.findSaveCandidates.mockResolvedValue([savable(gap)]);
                await advancer.advance(COOK, CALLER, IMPORT_ID);

                expect(items.holdItem).toHaveBeenCalledWith(IMPORT_ID, 0, 4, { reason: 'item', cookKey: null });
            }

            expect(recipes.create).not.toHaveBeenCalled();

            // The cook gives them in the wizard: a decision (the revision moves), and the save sends exactly those values.
            items.holdItem.mockClear();
            items.findSaveCandidates.mockResolvedValue([
                savable({ decisionRev: 5, servings: 3, prepTimeMinutes: 0, cookTimeMinutes: 25 }),
            ]);
            await advancer.advance(COOK, CALLER, IMPORT_ID);

            expect(items.holdItem).not.toHaveBeenCalled();
            expect(recipes.create.mock.calls[0]?.[1]).toMatchObject({
                servings: 3,
                prepTimeMinutes: 0,
                cookTimeMinutes: 25,
                totalTimeMinutes: 25,
            });
        });

        it('the view names needsServings and needsTimes in a shape the published contract accepts', async () => {
            const listed = (file: Parameters<typeof makeListedItem>[0]) =>
                makeListedItem({ stage: 'matched', matchedAt: new Date(), statementKind: 'authored', ...file });
            const base = { cuisine: 'Thai', servings: 4, prepTimeMinutes: 1, cookTimeMinutes: 1, totalTimeMinutes: 2 };

            items.findPage.mockResolvedValue([
                listed({
                    ordinal: 0,
                    saveFacts: { file: { ...base, servings: null }, ingredientLineCount: 1, stepCount: 1 },
                }),
                listed({
                    ordinal: 1,
                    saveFacts: { file: { ...base, prepTimeMinutes: null }, ingredientLineCount: 1, stepCount: 1 },
                }),
            ]);

            const { service } = await compile();
            const view = await service.getView(COOK, IMPORT_ID, {});

            expect(importViewSchema.parse(view)).toEqual(view);
            expect(view.items.map((item) => item.issue)).toEqual([
                { reason: 'needsServings' },
                { reason: 'needsTimes' },
            ]);
        });

        it('⛔ a refused recipe is named, counted and never saved: the view parses, and an advance does not touch it', async () => {
            imports.countsByStage.mockResolvedValue({
                total: 2,
                received: 0,
                parsing: 0,
                matched: 0,
                saved: 0,
                refused: 2,
            });
            items.findPage.mockResolvedValue([
                makeListedItem({ ordinal: 0, stage: 'received', refusal: 'noIngredients' }),
                makeListedItem({ ordinal: 1, stage: 'received', refusal: 'noSteps' }),
            ]);

            const { service, advancer } = await compile();
            const view = await service.getView(COOK, IMPORT_ID, {});

            expect(importViewSchema.parse(view)).toEqual(view);
            expect(view.counts).toMatchObject({ total: 2, received: 0, refused: 2 });
            expect(view.items.map((item) => item.issue)).toEqual([{ reason: 'noIngredients' }, { reason: 'noSteps' }]);

            await advancer.advance(COOK, CALLER, IMPORT_ID);

            expect(recipes.create).not.toHaveBeenCalled();
        });

        it("the step shows no cuisine, and the cook's cuisine reaches the item as a decision", async () => {
            items.findItem.mockResolvedValue(noCuisine);
            items.recordChoices.mockResolvedValue('ok');
            lines.findForItem.mockResolvedValue([]);
            const { steps } = await compile();
            const step = await steps.step(COOK, CALLER, IMPORT_ID, 0, DEADLINE);

            expect(importStepResponseSchema.parse(step)).toEqual(step);
            expect(step.cuisine).toBeNull();

            await steps.recordChoices(COOK, CALLER, IMPORT_ID, 0, { cuisine: 'Thai' }, DEADLINE);

            expect(items.recordChoices).toHaveBeenCalledWith(IMPORT_ID, 0, { cuisine: 'Thai' });
        });

        it("the step shows servings and times as null, and the cook's servings and times reach the item as decisions", async () => {
            items.findItem.mockResolvedValue(savable({ payload: { title: 'Soup' } }));
            items.recordChoices.mockResolvedValue('ok');
            lines.findForItem.mockResolvedValue([]);
            const { steps } = await compile();
            const step = await steps.step(COOK, CALLER, IMPORT_ID, 0, DEADLINE);

            expect(importStepResponseSchema.parse(step)).toEqual(step);
            expect(step).toMatchObject({
                servings: null,
                prepTimeMinutes: null,
                cookTimeMinutes: null,
                totalTimeMinutes: null,
            });

            await steps.recordChoices(
                COOK,
                CALLER,
                IMPORT_ID,
                0,
                { servings: 6, prepTimeMinutes: 0, cookTimeMinutes: 30 },
                DEADLINE,
            );

            expect(items.recordChoices).toHaveBeenCalledWith(IMPORT_ID, 0, {
                servings: 6,
                prepTimeMinutes: 0,
                cookTimeMinutes: 30,
            });
        });
    });
    describe('⛔ "From another person" (S004-F, ADR-0108): saved private, uses a slot, writes no attestation', () => {
        const fromPerson = (patch: Parameters<typeof makeItem>[0] = {}) =>
            makeItem({
                stage: 'matched',
                matchedAt: new Date(Date.now() - 60_000),
                allowanceSpentAt: new Date(),
                statementKind: 'fromPerson',
                decisionRev: 4,
                servings: 3,
                prepTimeMinutes: 0,
                cookTimeMinutes: 25,
                payload: {
                    title: 'Soup',
                    cuisine: 'Thai',
                    ingredientLines: ['2 cups milk'],
                    steps: [{ instruction: 'Heat.' }],
                },
                ...patch,
            });
        /** A slot port that reads the free-cook rule over `used` private recipes: the limit comes from the constant. */
        const asked = vi.fn();
        const slotsUsed = (used: number): PrivateSlotsPort => ({
            hasAvailable: (principal) => {
                asked(principal);

                return Promise.resolve(hasFreePrivateSlot(privateSlotAllowanceOf({ isPremium: false }), used));
            },
        });

        beforeEach(() => {
            lines.findForItem.mockResolvedValue([makeLine({ id: 'L0' })]);
        });

        it('AE4: an advance saves it PRIVATE with statement kind fromPerson and no attestation (no `statement` on the create)', async () => {
            items.findSaveCandidates.mockResolvedValue([fromPerson()]);
            const { advancer } = await compile();

            await advancer.advance(COOK, CALLER, IMPORT_ID);

            expect(recipes.create).toHaveBeenCalledTimes(1);
            expect(recipes.create.mock.calls[0]?.[1]).toMatchObject({ visibility: 'private' });
            expect(recipes.create.mock.calls[0]?.[1]).not.toHaveProperty('statement');
            expect(recipes.create.mock.calls[0]?.[3]).toMatchObject({ provenance: { statementKind: 'fromPerson' } });
        });

        it('AE5: the save asks the slot port for a fromPerson item as for "I wrote this": it saves while a slot is free and pauses when none is', async () => {
            for (const statementKind of ['fromPerson', 'authored'] as const) {
                recipes.create.mockClear();
                items.deferItem.mockClear();
                asked.mockClear();
                items.findSaveCandidates.mockResolvedValue([fromPerson({ statementKind })]);

                await (await compile(slotsUsed(FREE_PRIVATE_SLOT_LIMIT - 1))).advancer.advance(COOK, CALLER, IMPORT_ID);
                expect(asked).toHaveBeenCalledWith(COOK);
                expect(recipes.create).toHaveBeenCalledTimes(1);

                recipes.create.mockClear();
                await (await compile(slotsUsed(FREE_PRIVATE_SLOT_LIMIT))).advancer.advance(COOK, CALLER, IMPORT_ID);
                expect(recipes.create).not.toHaveBeenCalled();
                expect(items.deferItem).toHaveBeenCalledWith(IMPORT_ID, 0);
            }
        });

        it('AE6: a Public request is refused: nothing is created and the item is held for its visibility', async () => {
            items.findSaveCandidates.mockResolvedValue([fromPerson({ visibility: 'public' })]);
            const { advancer } = await compile();

            await advancer.advance(COOK, CALLER, IMPORT_ID);

            expect(recipes.create).not.toHaveBeenCalled();
            // Held at the revision the save read, for the cook's plan (the visibility hold every refused request gets).
            expect(items.holdItem).toHaveBeenCalledTimes(1);
            expect(items.holdItem).toHaveBeenCalledWith(IMPORT_ID, 0, 4, {
                reason: 'visibility',
                cookKey: 'real/enforce/free',
            });
        });

        it('AE7: the recipe the import creates is source-locked: the cook cannot change it to "I wrote this"', async () => {
            items.findSaveCandidates.mockResolvedValue([fromPerson()]);
            const { advancer } = await compile();

            await advancer.advance(COOK, CALLER, IMPORT_ID);

            const provenance = resolveStatementProvenance({ kind: 'fromPerson' });

            // What the import hands the create is the policy's own reading of the statement; the lock is judged on it.
            expect(provenance).toBeDefined();
            expect(recipes.create.mock.calls[0]?.[3]).toMatchObject({ provenance });

            if (provenance === undefined) {
                return;
            }

            expect(
                sourceLockOf({
                    sourceType: provenance.sourceType,
                    sourceKind: provenance.sourceKind,
                    statementKind: provenance.statementKind,
                    clonedFromId: null,
                    sourceRecordId: null,
                    sourceConfirmed: false,
                }),
            ).toBe('locked');
        });

        it('AE9: a missing cuisine holds it exactly as it holds "I wrote this", and its label is the cook\'s own', async () => {
            for (const statementKind of ['fromPerson', 'authored'] as const) {
                items.holdItem.mockClear();
                items.findSaveCandidates.mockResolvedValue([
                    fromPerson({
                        statementKind,
                        payload: { title: 'Soup', ingredientLines: ['2 cups milk'], steps: [{ instruction: 'Heat.' }] },
                    }),
                ]);
                await (await compile()).advancer.advance(COOK, CALLER, IMPORT_ID);

                expect(items.holdItem).toHaveBeenCalledWith(IMPORT_ID, 0, 4, { reason: 'item', cookKey: null });
            }
        });

        it("AE9b: the recipe it saves carries the cook's own label (user_created), no source kind", async () => {
            items.findSaveCandidates.mockResolvedValue([fromPerson()]);
            await (await compile()).advancer.advance(COOK, CALLER, IMPORT_ID);

            expect(recipes.create.mock.calls[0]?.[3]).toMatchObject({
                provenance: { sourceType: 'user_created', sourceKind: null },
            });
        });

        it('AE1: the view carries the statement as `fromPerson` and parses against the published contract', async () => {
            items.findPage.mockResolvedValue([
                makeListedItem({ stage: 'matched', matchedAt: new Date(), statementKind: 'fromPerson' }),
            ]);
            const { service } = await compile();
            const view = await service.getView(COOK, IMPORT_ID, {});

            expect(importViewSchema.parse(view)).toEqual(view);
            expect(view.items[0]?.statement).toStrictEqual({ kind: 'fromPerson' });
        });
    });
});
