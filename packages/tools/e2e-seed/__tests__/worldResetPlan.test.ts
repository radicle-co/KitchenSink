/**
 * The reset is a RECONCILIATION, not a mutation script: it compares the signer's library to the manifest
 * and emits the difference. Keeping that decision pure is what makes it testable at all — the applier that
 * carries it out talks to a deployed service over HTTP.
 *
 * Every assertion below is written to fail if the planner is subtly wrong, not merely if it is absent.
 */
import { describe, expect, it } from 'vitest';

import { deriveFixtureManifest } from '../src/fixtureManifest.js';
import {
    planPrivateFoodRecipe,
    planWorldReset,
    RESET_MODES,
    resetModeFrom,
    type PrivateFoodRecipeRow,
    type WorldSnapshot,
} from '../src/worldResetPlan.js';

const RUN = 'gh42-1-maestro';
const manifest = deriveFixtureManifest(RUN, 'android', 1);

/** The recipes the SIGNER is supposed to own. The co-author's risotto is deliberately not among them. */
const signerRecipes = manifest.recipes.filter((r) => r.owner === 'signer');
const signerTitles = signerRecipes.map((r) => r.title);

/** A library row for a manifest title, AT the manifest's visibility — the settled shape of that row. */
const row = (id: string, title: string): WorldSnapshot['recipes'][number] => ({
    id,
    title,
    visibility: signerRecipes.find((recipe) => recipe.title === title)?.visibility ?? 'private',
});

const snapshot = (over: Partial<WorldSnapshot> = {}): WorldSnapshot => ({
    recipes: [],
    collections: [],
    ...over,
});

const settled = (): WorldSnapshot => snapshot({ recipes: signerTitles.map((title, index) => row(`r${index}`, title)) });

describe('planWorldReset — seeded mode', () => {
    it('plans nothing at all against a world that already matches', () => {
        const plan = planWorldReset(settled(), manifest, 'seeded');

        // The flat case matters: this runs ~35 times per job, and a plan that recreated the world every
        // time would spend the write throttle and add a minute per flow for no change.
        expect(plan).toEqual({ deleteRecipeIds: [], deleteCollectionIds: [], create: [], createCollections: [] });
    });

    it('creates every signer recipe against an empty world, and NEVER the co-author"s', () => {
        const plan = planWorldReset(snapshot(), manifest, 'seeded');

        expect(plan.create.map((recipe) => recipe.title)).toEqual(signerTitles);
        expect(plan.create.every((recipe) => recipe.owner === 'signer')).toBe(true);
        expect(plan.create.map((r) => r.baseTitle)).not.toContain('Herb Risotto');
    });

    it('deletes what a flow left behind — a created recipe, and a clone of the co-author"s', () => {
        const plan = planWorldReset(
            snapshot({
                recipes: [
                    ...signerTitles.map((title, index) => row(`r${index}`, title)),
                    { id: 'made', title: 'Maestro Weeknight Soup', visibility: 'private' },
                    { id: 'cloned', title: `Herb Risotto ${RUN}`, visibility: 'public' },
                ],
            }),
            manifest,
            'seeded',
        );

        expect([...plan.deleteRecipeIds].sort()).toEqual(['cloned', 'made']);
        expect(plan.create).toEqual([]);
    });

    it('restores a recipe an earlier flow RENAMED, by deleting the renamed row and recreating it', () => {
        // `edit.yaml` suffixes a title with " (edited)". The renamed row is no longer any manifest title,
        // so it goes — and the manifest title is then missing, so it comes back. Both halves, one pass.
        const [first, ...rest] = signerTitles;
        const plan = planWorldReset(
            snapshot({
                recipes: [
                    row('edited', `${first ?? ''} (edited)`),
                    ...rest.map((title, index) => row(`r${index}`, title)),
                ],
            }),
            manifest,
            'seeded',
        );

        expect(plan.deleteRecipeIds).toEqual(['edited']);
        expect(plan.create.map((recipe) => recipe.title)).toEqual([first]);
    });

    it('restores a recipe an earlier flow left at the WRONG VISIBILITY, by deleting and recreating it', () => {
        // `visibility.yaml` flips the seeded PRIVATE lamb to public and back. A flow that dies between the two
        // legs leaves a row whose TITLE still matches the manifest, so a title-only reconciliation would keep
        // it — and every later flow of the run would open a public lamb the manifest says is private, while the
        // preview's public Discover feed carried it. The row is residue in the same sense a renamed row is.
        const lamb = signerRecipes.find((recipe) => recipe.key === 'lamb');
        const others = signerRecipes.filter((recipe) => recipe.key !== 'lamb');
        expect(lamb?.visibility).toBe('private');

        const plan = planWorldReset(
            snapshot({
                recipes: [
                    { id: 'flipped', title: lamb?.title ?? '', visibility: 'public' },
                    ...others.map((recipe, index) => row(`r${index}`, recipe.title)),
                ],
            }),
            manifest,
            'seeded',
        );

        expect(plan.deleteRecipeIds).toEqual(['flipped']);
        expect(plan.create.map((recipe) => recipe.title)).toEqual([lamb?.title]);
    });

    it('keeps the row at the RIGHT visibility when a same-titled row is at the wrong one', () => {
        // Order must not decide which of two same-titled rows survives: the one that matches the manifest does.
        const lamb = signerRecipes.find((recipe) => recipe.key === 'lamb');
        const others = signerRecipes.filter((recipe) => recipe.key !== 'lamb');

        const plan = planWorldReset(
            snapshot({
                recipes: [
                    { id: 'flipped', title: lamb?.title ?? '', visibility: 'public' },
                    { id: 'right', title: lamb?.title ?? '', visibility: 'private' },
                    ...others.map((recipe, index) => row(`r${index}`, recipe.title)),
                ],
            }),
            manifest,
            'seeded',
        );

        expect(plan.deleteRecipeIds).toEqual(['flipped']);
        expect(plan.create).toEqual([]);
    });

    it('restores a recipe an earlier flow DELETED', () => {
        const plan = planWorldReset(
            snapshot({ recipes: signerTitles.slice(1).map((title, index) => row(`r${index}`, title)) }),
            manifest,
            'seeded',
        );

        expect(plan.deleteRecipeIds).toEqual([]);
        expect(plan.create.map((recipe) => recipe.title)).toEqual([signerTitles[0]]);
    });

    it('keeps ONE row per manifest title and deletes the duplicates', () => {
        // A flow that clones an owned recipe leaves two rows with the same title. Keeping both would make
        // an anchored `tapOn` ambiguous and a count assertion wrong.
        const plan = planWorldReset(
            snapshot({
                recipes: [
                    ...signerTitles.map((title, index) => row(`r${index}`, title)),
                    row('dupe', signerTitles[0] ?? ''),
                ],
            }),
            manifest,
            'seeded',
        );

        expect(plan.deleteRecipeIds).toEqual(['dupe']);
        expect(plan.create).toEqual([]);
    });

    it('always clears collections — the seeded world contains none, and the flows assert that', () => {
        const plan = planWorldReset(
            snapshot({ recipes: signerTitles.map((t, i) => row(`r${i}`, t)), collections: [{ id: 'c1' }] }),
            manifest,
            'seeded',
        );

        expect(plan.deleteCollectionIds).toEqual(['c1']);
    });

    it('is stable under input order — the same world plans the same way however it is listed', () => {
        const forwards = planWorldReset(settled(), manifest, 'seeded');
        const world = settled();
        const backwards = planWorldReset({ ...world, recipes: [...world.recipes].reverse() }, manifest, 'seeded');

        expect(backwards).toEqual(forwards);
    });
});

describe('planWorldReset — empty mode', () => {
    it('deletes everything and creates nothing', () => {
        // `recipes/emptyLibrary` is the ONE flow that runs against a genuinely empty library — the
        // first-run screen a new account opens on, which the seeded fixture is exactly what hides.
        const plan = planWorldReset(
            snapshot({ recipes: signerTitles.map((t, i) => row(`r${i}`, t)), collections: [{ id: 'c1' }] }),
            manifest,
            'empty',
        );

        expect(plan.create).toEqual([]);
        expect(plan.deleteRecipeIds).toHaveLength(signerTitles.length);
        expect(plan.deleteCollectionIds).toEqual(['c1']);
    });

    it('plans nothing against a world that is already empty', () => {
        expect(planWorldReset(snapshot(), manifest, 'empty')).toEqual({
            deleteRecipeIds: [],
            deleteCollectionIds: [],
            create: [],
            createCollections: [],
        });
    });
});

/**
 * The signer's private-food draft survives every per-flow reset: `publishRefusedForPrivateFood` needs it and nothing else
 * makes it. The planner SPARES it when present and never plans to create it (its line is bound to a food, which the applier
 * cannot name); `reset.ts` makes it again through `ensurePrivateFoodRecipe`, which judges it as a pair with its food.
 */
describe('planWorldReset — the signer’s private-food draft', () => {
    const fixture = manifest.privateFoodRecipe;
    const kept = (): WorldSnapshot =>
        snapshot({
            recipes: [
                ...signerTitles.map((title, index) => row(`r${index}`, title)),
                { id: 'pf', title: fixture.title, visibility: fixture.visibility },
            ],
        });

    it.each(['seeded', 'ambiguity', 'library'] as const)('%s: leaves it alone and plans nothing', (mode) => {
        const plan = planWorldReset(kept(), manifest, mode);

        expect(plan.deleteRecipeIds).not.toContain('pf');
        expect(plan.create.map((recipe) => recipe.title)).not.toContain(fixture.title);
    });

    it('⛔ never plans to create it when it is missing: the applier cannot bind its food', () => {
        const plan = planWorldReset(snapshot(), manifest, 'seeded');

        expect(plan.create.map((recipe) => recipe.title)).not.toContain(fixture.title);
    });

    it('empty mode deletes it: the library must be genuinely empty', () => {
        expect(planWorldReset(kept(), manifest, 'empty').deleteRecipeIds).toContain('pf');
    });

    it('deletes a copy of it at the wrong visibility, as it does any manifest title', () => {
        const plan = planWorldReset(
            snapshot({ recipes: [{ id: 'bad', title: fixture.title, visibility: 'private' }] }),
            manifest,
            'seeded',
        );

        expect(plan.deleteRecipeIds).toEqual(['bad']);
    });
});

/**
 * The signer's private-food recipe is judged as a PAIR with its food. The binding id passed in is the one the
 * food has NOW — `ensurePrivateFoodRecipe` authors or re-binds the food first — so "the row points at this binding"
 * is exactly "the row points at a food that still exists".
 */
describe('planPrivateFoodRecipe', () => {
    const BINDING = 'binding-now';
    /** The fixture the rows are judged against: PRIVATE (a private food lives only in a private recipe), one line. */
    const FIXTURE = manifest.privateFoodRecipe;

    /** A row as the co-author reads it: private, one line bound to the food's current binding. */
    const intact = (id: string, over: Partial<PrivateFoodRecipeRow> = {}): PrivateFoodRecipeRow => ({
        id,
        visibility: FIXTURE.visibility,
        lineBindingIds: [BINDING],
        ...over,
    });

    it('creates the recipe when no row carries the title', () => {
        expect(planPrivateFoodRecipe([], FIXTURE, BINDING)).toEqual({ action: 'create', deleteRecipeIds: [] });
    });

    it('keeps an intact pair and writes nothing', () => {
        expect(planPrivateFoodRecipe([intact('r1')], FIXTURE, BINDING)).toEqual({
            action: 'keep',
            recipeId: 'r1',
            deleteRecipeIds: [],
        });
    });

    /**
     * ⛔ THE CASE A TITLE-ONLY CHECK GETS WRONG. A purge removed the food and kept the recipe; the food was then
     * authored again under a new binding. The old row still has the right title, but its line reads `FOOD_REMOVED`,
     * not private — so the flow would fail on a state the app is right to show.
     */
    it('replaces a row whose line points at a binding the food no longer has', () => {
        expect(
            planPrivateFoodRecipe([intact('stale', { lineBindingIds: ['binding-before-purge'] })], FIXTURE, BINDING),
        ).toEqual({ action: 'create', deleteRecipeIds: ['stale'] });
    });

    // REWRITTEN for the signer-owned fixture: it is a PUBLIC draft, so the wrong visibility is a private row.
    it('replaces a row at the wrong visibility', () => {
        expect(planPrivateFoodRecipe([intact('open', { visibility: 'private' })], FIXTURE, BINDING)).toEqual({
            action: 'create',
            deleteRecipeIds: ['open'],
        });
    });

    it('replaces a row with a second line or no line — the flow asserts the ONE line', () => {
        expect(
            planPrivateFoodRecipe([intact('two', { lineBindingIds: [BINDING, 'other'] })], FIXTURE, BINDING),
        ).toEqual({
            action: 'create',
            deleteRecipeIds: ['two'],
        });
        expect(planPrivateFoodRecipe([intact('none', { lineBindingIds: [] })], FIXTURE, BINDING)).toEqual({
            action: 'create',
            deleteRecipeIds: ['none'],
        });
    });

    it('keeps ONE intact row and deletes every other row with the title, whatever the order', () => {
        const rows = [intact('stale', { lineBindingIds: ['old'] }), intact('good'), intact('dupe')];

        expect(planPrivateFoodRecipe(rows, FIXTURE, BINDING)).toEqual({
            action: 'keep',
            recipeId: 'good',
            deleteRecipeIds: ['stale', 'dupe'],
        });
        const reversed = planPrivateFoodRecipe([...rows].reverse(), FIXTURE, BINDING);

        expect(reversed.action).toBe('keep');
        expect(reversed.deleteRecipeIds).toHaveLength(2);
        expect(reversed.deleteRecipeIds).toContain('stale');
    });
});

/**
 * Audit 2026-10-19, plan 013 C3. The ambiguity probe is made by `ensureAmbiguityProbe` AFTER the reconcile, so the
 * reconcile must treat it as residue: otherwise a probe whose lines a pick already re-pointed would be KEPT by title,
 * and the flow would open a recipe with nothing left to review.
 */
describe('planWorldReset — ambiguity mode', () => {
    it('plans exactly what seeded mode plans, against a settled world', () => {
        expect(planWorldReset(settled(), manifest, 'ambiguity')).toEqual(planWorldReset(settled(), manifest, 'seeded'));
    });

    it('⛔ deletes a probe left by an earlier run, whatever state its lines are in, and never plans to create one', () => {
        const stale = row('probe', manifest.ambiguityProbeTitle);
        const plan = planWorldReset(snapshot({ recipes: [...settled().recipes, stale] }), manifest, 'ambiguity');

        expect(plan.deleteRecipeIds).toEqual(['probe']);
        expect(plan.create).toEqual([]);
    });

    it('seeded mode deletes the probe too, so every flow after the review sees "3 recipes" again', () => {
        const stale = row('probe', manifest.ambiguityProbeTitle);
        const plan = planWorldReset(snapshot({ recipes: [...settled().recipes, stale] }), manifest, 'seeded');

        expect(plan.deleteRecipeIds).toEqual(['probe']);
    });
});

/**
 * `recipes/needsReviewJump` opens the owner's needs-review probe, made by `ensureNeedsReviewProbe` AFTER the reconcile. As
 * with the ambiguity probe, the reconcile must treat it as residue in EVERY mode (including its own), or a probe whose line
 * a flow edited would be kept by title and the next run would open a recipe that no longer reads NEEDS_REVIEW.
 */
describe('planWorldReset — needsReview mode', () => {
    it('plans exactly what seeded mode plans, against a settled world', () => {
        expect(planWorldReset(settled(), manifest, 'needsReview')).toEqual(
            planWorldReset(settled(), manifest, 'seeded'),
        );
    });

    it('⛔ deletes a probe left by an earlier run, and never plans to create one', () => {
        const stale = row('probe', manifest.needsReviewProbeTitle);
        const plan = planWorldReset(snapshot({ recipes: [...settled().recipes, stale] }), manifest, 'needsReview');

        expect(plan.deleteRecipeIds).toEqual(['probe']);
        expect(plan.create).toEqual([]);
    });

    it('every other mode deletes the probe too, so no later flow sees "4 recipes"', () => {
        const stale = row('probe', manifest.needsReviewProbeTitle);

        for (const mode of ['seeded', 'ambiguity', 'library', 'empty'] as const) {
            expect(planWorldReset(snapshot({ recipes: [stale] }), manifest, mode).deleteRecipeIds).toEqual(['probe']);
        }
    });
});

/**
 * `recipes/headerScrollsAway` scrolls the Recipes list until the header leaves the screen, so its library must be longer
 * than a screen. The extra recipes belong to that flow's mode ALONE: every other flow asserts "3 recipes" on the signer's
 * library, so the fillers are residue in every other mode, by title, exactly as the ambiguity probe is.
 */
describe('planWorldReset — library mode', () => {
    it('creates the signer recipes AND the fillers against an empty world', () => {
        const plan = planWorldReset(snapshot(), manifest, 'library');

        expect(plan.create.map((recipe) => recipe.title)).toEqual([
            ...signerTitles,
            ...manifest.libraryFillers.map((recipe) => recipe.title),
        ]);
    });

    it('holds more than a screenful of recipes: the signer three plus at least six fillers', () => {
        expect(manifest.libraryFillers.length).toBeGreaterThanOrEqual(6);
        expect(new Set(manifest.libraryFillers.map((recipe) => recipe.title)).size).toBe(
            manifest.libraryFillers.length,
        );
    });

    it('plans nothing against a library that already holds the fillers', () => {
        const settledLibrary = snapshot({
            recipes: [...signerTitles, ...manifest.libraryFillers.map((recipe) => recipe.title)].map((title, index) =>
                row(`r${index}`, title),
            ),
        });

        expect(planWorldReset(settledLibrary, manifest, 'library')).toEqual({
            deleteRecipeIds: [],
            deleteCollectionIds: [],
            create: [],
            createCollections: [],
        });
    });

    it('⛔ seeded mode deletes the fillers, so every flow after the long-library one sees "3 recipes" again', () => {
        const fillerRows = manifest.libraryFillers.map((recipe, index) => row(`f${index}`, recipe.title));
        const plan = planWorldReset(snapshot({ recipes: [...settled().recipes, ...fillerRows] }), manifest, 'seeded');

        expect(plan.deleteRecipeIds).toEqual(fillerRows.map((filler) => filler.id));
        expect(plan.create).toEqual([]);
    });

    it('keeps the fillers out of the seeded manifest, which every other flow counts', () => {
        const fillerTitles = new Set(manifest.libraryFillers.map((recipe) => recipe.title));

        expect(manifest.recipes.some((recipe) => fillerTitles.has(recipe.title))).toBe(false);
        expect(manifest.libraryFillers.every((recipe) => recipe.owner === 'signer')).toBe(true);
    });
});

/**
 * The cooking-mode Maestro flow alone holds the signer's multi-sentence cooking recipe. Like the
 * fillers and the ambiguity probe, it is residue in every other mode, by its title, so no other flow's count moves.
 */
describe('planWorldReset — cooking mode', () => {
    const cooking = manifest.cookingRecipe;
    const twin = manifest.twinLinesRecipe;
    const crostini = manifest.privateFoodRecipe;

    it('creates the signer recipes AND the cooking recipe against an empty world', () => {
        const plan = planWorldReset(snapshot(), manifest, 'cooking');

        expect(plan.create.map((recipe) => recipe.title)).toEqual([...signerTitles, cooking.title, twin.title]);
    });

    it('plans nothing against a library that already holds the cooking recipe at its visibility', () => {
        const world = snapshot({
            recipes: [
                ...settled().recipes,
                { id: 'cook', title: cooking.title, visibility: cooking.visibility },
                { id: 'twin', title: twin.title, visibility: twin.visibility },
            ],
        });

        expect(planWorldReset(world, manifest, 'cooking')).toEqual({
            deleteRecipeIds: [],
            deleteCollectionIds: [],
            create: [],
            createCollections: [],
        });
    });

    it('replaces a cooking recipe a flow left public', () => {
        const world = snapshot({
            recipes: [
                ...settled().recipes,
                { id: 'cook', title: cooking.title, visibility: 'public' },
                { id: 'twin', title: twin.title, visibility: twin.visibility },
            ],
        });
        const plan = planWorldReset(world, manifest, 'cooking');

        expect(plan.deleteRecipeIds).toEqual(['cook']);
        expect(plan.create.map((recipe) => recipe.title)).toEqual([cooking.title]);
    });

    it.each(['seeded', 'ambiguity', 'library', 'empty'] as const)(
        '⛔ %s mode deletes the cooking recipe, so every other flow keeps its count',
        (mode) => {
            const world = snapshot({
                recipes: [...settled().recipes, { id: 'cook', title: cooking.title, visibility: cooking.visibility }],
            });
            const plan = planWorldReset(world, manifest, mode);

            expect(plan.deleteRecipeIds).toContain('cook');
            expect(plan.create.map((recipe) => recipe.title)).not.toContain(cooking.title);
        },
    );

    it.each(['seeded', 'ambiguity', 'library', 'empty'] as const)(
        '⛔ %s mode deletes the twin-lines recipe, so every other flow keeps its count',
        (mode) => {
            const world = snapshot({
                recipes: [...settled().recipes, { id: 'twin', title: twin.title, visibility: twin.visibility }],
            });
            const plan = planWorldReset(world, manifest, mode);

            expect(plan.deleteRecipeIds).toContain('twin');
            expect(plan.create.map((recipe) => recipe.title)).not.toContain(twin.title);
        },
    );

    // qse condition 5: row 6 (a draft offers no Start cooking) opens the signer's Crostini draft, so the cooking mode must
    // keep it like every non-empty mode does — on every lane, since each lane derives its own manifest.
    it('⛔ spares the Crostini draft on every platform and shard, and never creates it here', () => {
        for (const platform of ['android', 'ios'] as const) {
            for (const shard of [1, 2, 3]) {
                const lane = deriveFixtureManifest(`${RUN}-${platform}-${String(shard)}`, platform, shard);
                const world = snapshot({
                    recipes: [{ id: 'draft', title: lane.privateFoodRecipe.title, visibility: crostini.visibility }],
                });
                const plan = planWorldReset(world, lane, 'cooking');

                expect(plan.deleteRecipeIds).not.toContain('draft');
                expect(plan.create.map((recipe) => recipe.title)).not.toContain(lane.privateFoodRecipe.title);
            }
        }
    });
});

describe('resetModeFrom', () => {
    it('reads each mode the planner defines, cooking included, and defaults to seeded', () => {
        expect(RESET_MODES).toContain('cooking');

        for (const mode of RESET_MODES) {
            expect(resetModeFrom(['--mode', mode])).toBe(mode);
        }

        expect(resetModeFrom([])).toBe('seeded');
    });

    it('refuses a mode the planner does not define, or a missing value', () => {
        expect(() => resetModeFrom(['--mode', 'cookng'])).toThrow(/--mode must be one of/u);
        expect(() => resetModeFrom(['--mode'])).toThrow(/--mode must be one of/u);
    });
});

describe('planWorldReset — collections mode', () => {
    it('creates the pagination target FIRST, then twenty fillers, so the target lands on the second page', () => {
        const plan = planWorldReset(settled(), manifest, 'collections');

        expect(plan.createCollections).toEqual([
            'Maestro pagination target',
            ...Array.from({ length: 20 }, () => 'Maestro pagination filler'),
        ]);
        expect(plan.create).toEqual([]);
    });

    it('still clears the collections already there', () => {
        const plan = planWorldReset({ ...settled(), collections: [{ id: 'old' }] }, manifest, 'collections');

        expect(plan.deleteCollectionIds).toEqual(['old']);
    });

    it('creates no collection in any other mode', () => {
        for (const mode of RESET_MODES.filter((candidate) => candidate !== 'collections')) {
            expect(planWorldReset(snapshot(), manifest, mode).createCollections, mode).toEqual([]);
        }
    });
});
