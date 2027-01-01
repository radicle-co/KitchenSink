/**
 * THE SEEDED WORLD FOR ONE DEPLOYED RUN — its titles scoped by the run key, its identities the Maestro tier's
 * fixed pool slots, created through the product's own APIs.
 *
 * ## Why this is not `recipe-service`'s `seed.ts`
 *
 * `seed.ts` is a SCHEMA-level fixture and says so: it is "the ONE authoritative definition of the seeded
 * world" *for `tests/globalSetup.ts` and the recipe-service's own specs*. It writes rows an HTTP caller
 * cannot produce — two owners, fixed UUIDs, an ingredient line with `unit: ''` ("the one shape the wire
 * INPUT schema would reject, so seeding it keeps the read path honest"), and a hand-maintained
 * `ingredient_names_text` mirroring a trigger's input. No package can import it: `recipe-service` declares no
 * `exports`, deliberately. Only repo guards read it, by path (`maestroFixtureWorld.test.ts`).
 *
 * This module is a DIFFERENT thing with the same shape: the world a deployed run creates for itself, over
 * HTTP, as pool identities it LEASES (owner ruling 2026-09-13: no test run creates a Clerk user) and whose data
 * `resetPool` empties before and after the run. Its reason to change is what the Maestro flows assert and what
 * the API permits — not the recipe database's schema.
 *
 * ⚠️ The two must agree on every scalar the flows read, because the flows were written against `seed.ts`
 * and cite it by name (`servingScale.yaml` asserts 2 servings and 10/10/20 minutes "per
 * packages/services/recipe-service/src/database/seed.ts"). That agreement is ASSERTED, by
 * `packages/tools/repoGuards/__tests__/maestroFixtureWorld.test.ts`: every `SEED_WORLD` recipe matches the `seed.ts`
 * recipe of the same title on every field its definition declares but `key`, and no other `seed.ts` recipe is the
 * signer's.
 * Changing the asparagus's servings in one place is a red test naming both files.
 *
 * ## The two things the API changes about the world
 *
 * ⛔ `unit` is OMITTED where `seed.ts` writes `''`. The read projection turns an empty unit back into an
 * absent one, so the rendered detail is identical — but the write schema rejects the empty string, which is
 * exactly the asymmetry `seed.ts` exists to exercise from the other side.
 *
 * ⛔ Pan-Seared Duck is NOT reproduced. It is seeded to the PRO owner and no flow references it — grepped
 * across the whole `.maestro` corpus, zero hits — so creating it would be a fixture nothing reads.
 */
import {
    DOWNGRADED_OWNER_LANE_ID,
    MAESTRO_ERASURE_SHARD,
    maestroErasureSlots,
    maestroSlotForShard,
    POOL_PASSWORD,
    ROLE_LANE_IDS,
    slotFor,
    type MaestroPlatform,
} from '@kitchensink/e2e-fixtures/testPool';
import { MAX_SEARCH_FOOD_FILTERS } from '@kitchensink/schema-recipe';

import type { ProvisionedProbeWords } from './remoteProbeWords.js';

/**
 * The FOOD every run authors as the signer (`ensureProbeFood`) and NO seeded recipe uses.
 *
 * `recipes/searchNavigation.yaml` picks it in the discovery filter by this exact name and asserts the feed
 * collapses to "No matching recipes". The filter keys on food ids (plan 002 R45), and every seeded line is a
 * DECLARED name, which has no food id — so no seeded recipe can match it, and the food is private to the signer,
 * so no other user's recipe can either. `seed.ts` records the same invariant about its own pinned trio —
 * "attaching any of the three to a seed recipe turns that flow red" — and it is the one piece of knowledge
 * genuinely shared between the two worlds, so it is stated here ONCE and threaded to the flow rather than
 * restated in YAML.
 */
export const UNATTACHED_PROBE_INGREDIENT = 'Flour';

/**
 * The words in front of every CAP food's name: `<base> <runKey> N`, for N = 1 to `MAX_SEARCH_FOOD_FILTERS`.
 *
 * `recipes/discoverIngredientCap.yaml` fills the discovery filter to its cap with these, so they are foods the
 * SIGNER authors, for the reason `ensureProbeFood` gives. A bound food is the whole fixture: the filter's search
 * lists a food once the caller can see a binding of it (`IngredientsService.search`), with no recipe involved.
 *
 * ⚠️ Every other flow's ingredient search runs as the signer and so can see these six too. The food search
 * matches a name by substring, by trigram, and by the query's LAST word (`foodSearch.dao.ts`), so the base must
 * share no word with any text a flow types into a food search. It must be letters only (a run key is `[a-z0-9-]`),
 * because the flow puts the prefix inside a Maestro pattern.
 */
export const CAP_FOOD_BASE_NAME = 'Cap Probe';

/** Which identity owns a seeded recipe. */
export type FixtureOwner = 'signer' | 'coAuthor' | 'downgradedOwner';

/** One ingredient line. `unit` absent is the unitless line ("1 lemon", "8 lamb chops"). */
export interface FixtureIngredientLine {
    readonly name: string;
    readonly quantity: number;
    readonly unit?: string | undefined;
    /**
     * What the cook's source line said, verbatim (the wire's create-only `sourceLine`). Absent for an authored line. Only
     * the ambiguity probe and the needs-review probe set it: a source line is what the verification gate judges the bound
     * food AGAINST.
     */
    readonly sourceLine?: string | undefined;
}

/** One step. `timerSeconds` absent is a step with no timer. */
export interface FixtureStep {
    readonly instruction: string;
    readonly timerSeconds?: number | undefined;
}

/** A recipe in the seeded world, before its title is scoped to a run. */
export interface FixtureRecipeDefinition {
    readonly key: FixtureRecipeKey;
    readonly owner: FixtureOwner;
    readonly baseTitle: string;
    /** A `CUISINES` entry, spelled exactly as the list spells it: the service refuses to publish a recipe without one. */
    readonly cuisine: string;
    readonly description: string;
    readonly visibility: 'public' | 'private';
    /** `draft` for a recipe that must not be published (a public draft holding a private food); absent publishes. */
    readonly status?: 'draft';
    readonly servings: number;
    readonly prepTimeMinutes: number;
    readonly cookTimeMinutes: number;
    readonly totalTimeMinutes: number;
    readonly ingredients: readonly FixtureIngredientLine[];
    readonly steps: readonly FixtureStep[];
}

/** The recipes a run seeds, keyed the way the flows refer to them. */
export type FixtureRecipeKey =
    | 'lamb'
    | 'asparagus'
    | 'salad'
    | 'risotto'
    | 'privateFood'
    | 'ambiguityProbe'
    | 'needsReviewProbe'
    | 'downgradedStew'
    | 'libraryFiller'
    | 'cooking'
    | 'twinLines';

/** The cooking recipe's title before it is scoped to a run: `<base> <runKey>`. */
export const COOKING_RECIPE_BASE_TITLE = 'Cooking Mode Tray Bake';

/** The twin-lines recipe's title before it is scoped to a run: `<base> <runKey>`. */
export const TWIN_LINES_RECIPE_BASE_TITLE = 'Twin Butter Toast';

/**
 * The world, before run-scoping.
 *
 * ⚠️ OWNERSHIP IS LOAD-BEARING, not an arbitrary split. `risotto` belongs to the co-author because
 * `discoverDetailSaveCopy` saves a copy of it and then lands in the COPY's editor, which only its owner can open, and
 * `rating`'s docblock says it uses a recipe the signer does not own "so the own-recipe gate, Sc8, is NOT
 * engaged". No amount of seeding under one identity produces "a recipe you do not own". The other three are
 * the signer's, which, with the signer's public draft (`PRIVATE_FOOD_RECIPE`), is what makes `searchNavigation`'s "4 recipes" true.
 */
export const SEED_WORLD: readonly FixtureRecipeDefinition[] = [
    {
        key: 'lamb',
        owner: 'signer',
        baseTitle: 'Mediterranean Grilled Lamb',
        cuisine: 'Greek',
        description: 'Herb-marinated grilled lamb.',
        visibility: 'private',
        servings: 4,
        prepTimeMinutes: 15,
        cookTimeMinutes: 30,
        totalTimeMinutes: 45,
        ingredients: [
            { name: 'Lamb loin chops', quantity: 8, unit: undefined },
            { name: 'Olive oil', quantity: 3, unit: 'tbsp' },
            { name: 'Garlic', quantity: 3, unit: 'clove' },
            { name: 'Fresh oregano', quantity: 2, unit: 'tbsp' },
            { name: 'Lemon', quantity: 1, unit: undefined },
        ],
        steps: [
            {
                instruction:
                    'Whisk the olive oil, crushed garlic, chopped oregano and the juice of the lemon into a marinade.',
                timerSeconds: undefined,
            },
            {
                instruction: 'Coat the chops in the marinade and leave them to stand at room temperature.',
                timerSeconds: 1800,
            },
            {
                instruction:
                    'Grill the chops over high heat, turning once, until charred outside and pink at the bone.',
                timerSeconds: 480,
            },
            { instruction: 'Rest the chops loosely covered before serving.', timerSeconds: 300 },
        ],
    },
    {
        key: 'asparagus',
        owner: 'signer',
        baseTitle: 'Asparagus with Green Sauce',
        cuisine: 'Italian',
        description: 'Blanched asparagus, herb sauce.',
        visibility: 'private',
        servings: 2,
        prepTimeMinutes: 10,
        cookTimeMinutes: 10,
        totalTimeMinutes: 20,
        ingredients: [
            { name: 'Asparagus', quantity: 500, unit: 'g' },
            { name: 'Flat-leaf parsley', quantity: 30, unit: 'g' },
            { name: 'Capers', quantity: 1, unit: 'tbsp' },
            { name: 'Olive oil', quantity: 4, unit: 'tbsp' },
            { name: 'Lemon', quantity: 1, unit: undefined },
        ],
        steps: [
            { instruction: 'Snap the woody ends off the asparagus spears and discard them.', timerSeconds: undefined },
            {
                instruction: 'Blanch the spears in salted boiling water, then drop them straight into iced water.',
                timerSeconds: 180,
            },
            {
                instruction: 'Blend the parsley, capers, olive oil and lemon juice into a loose green sauce.',
                timerSeconds: undefined,
            },
            { instruction: 'Drain the spears well and spoon the green sauce over them.', timerSeconds: undefined },
        ],
    },
    {
        key: 'salad',
        owner: 'signer',
        baseTitle: 'Gourmet Garden Salad',
        cuisine: 'Mediterranean',
        description: 'Seasonal greens, vinaigrette.',
        visibility: 'public',
        servings: 2,
        prepTimeMinutes: 15,
        cookTimeMinutes: 0,
        totalTimeMinutes: 15,
        ingredients: [
            { name: 'Mixed salad greens', quantity: 150, unit: 'g' },
            { name: 'Cucumber', quantity: 1, unit: undefined },
            { name: 'Red wine vinegar', quantity: 1, unit: 'tbsp' },
            { name: 'Olive oil', quantity: 3, unit: 'tbsp' },
            { name: 'Sea salt', quantity: 1, unit: 'tsp' },
        ],
        steps: [
            {
                instruction: 'Wash and dry the salad greens, then tear them into a wide serving bowl.',
                timerSeconds: undefined,
            },
            {
                instruction: 'Shave the cucumber into ribbons and scatter them over the greens.',
                timerSeconds: undefined,
            },
            {
                instruction:
                    'Whisk the olive oil, red wine vinegar and sea salt into a vinaigrette and dress the salad just before serving.',
                timerSeconds: undefined,
            },
        ],
    },
    {
        key: 'risotto',
        owner: 'coAuthor',
        baseTitle: 'Herb Risotto',
        cuisine: 'Italian',
        description: 'Creamy risotto with fresh herbs.',
        visibility: 'public',
        servings: 4,
        prepTimeMinutes: 10,
        cookTimeMinutes: 25,
        totalTimeMinutes: 35,
        ingredients: [
            { name: 'Arborio rice', quantity: 320, unit: 'g' },
            { name: 'Vegetable stock', quantity: 1.2, unit: 'l' },
            { name: 'Parmesan cheese', quantity: 60, unit: 'g' },
            { name: 'Fresh chives', quantity: 2, unit: 'tbsp' },
            { name: 'Olive oil', quantity: 2, unit: 'tbsp' },
        ],
        steps: [
            {
                instruction: 'Bring the vegetable stock to a bare simmer and keep it beside the pan.',
                timerSeconds: undefined,
            },
            {
                instruction: 'Toast the arborio rice in the olive oil until the grains turn translucent at the edges.',
                timerSeconds: 120,
            },
            {
                instruction: 'Add the stock a ladle at a time, stirring, until the rice is creamy and just al dente.',
                timerSeconds: 1080,
            },
            {
                instruction:
                    'Beat in the parmesan and chives off the heat, then let the risotto settle before serving.',
                timerSeconds: 120,
            },
        ],
    },
];

/**
 * The co-author's PRIVATE food. The one line of {@link PRIVATE_FOOD_RECIPE} is bound to it.
 *
 * An authored food is private to its author until staff approve publishing it (ADR-0029 section 5), and a pool slot
 * cannot ask. It lives only in the co-author's private recipe, which the signer cannot read.
 *
 * The name must not appear in the recipe's own title, description or steps, and it must be plain letters, because a
 * flow puts it inside a Maestro pattern.
 */
export const PRIVATE_FOOD_NAME = 'Smoked Chili Oil';

/**
 * The SIGNER's public DRAFT whose one line — 2 tbsp — is bound to {@link PRIVATE_FOOD_NAME}, the signer's own private food. A
 * private food cannot be in a PUBLISHED public recipe (ADR-0029 section 4: the recipe database refuses it), but a draft may
 * hold one, which is exactly the state `publishRefusedForPrivateFood` needs: open it, press Publish, meet the refusal.
 *
 * ⛔ NOT IN {@link SEED_WORLD}. `provision`'s declared-name loop would publish a line with no food; `ensurePrivateFoodRecipe`
 * creates this one with its food, and the line's `name` is the FOOD's name, which is how `toCreateRequest` finds its binding.
 * The per-flow reset SPARES it (`planWorldReset`) and re-makes it (`reset.ts`), so it survives every flow.
 *
 * A draft is in no Discover rail, so it cannot displace the risotto `recipes/accessibility.yaml` waits for.
 */
export const PRIVATE_FOOD_RECIPE: FixtureRecipeDefinition = {
    key: 'privateFood',
    owner: 'signer',
    baseTitle: 'Secret Recipe Crostini',
    cuisine: 'Italian',
    description: 'Toasted bread with a drizzle.',
    visibility: 'public',
    status: 'draft',
    servings: 2,
    prepTimeMinutes: 10,
    cookTimeMinutes: 30,
    totalTimeMinutes: 40,
    ingredients: [{ name: PRIVATE_FOOD_NAME, quantity: 2, unit: 'tbsp' }],
    steps: [
        { instruction: 'Toast the bread slices until crisp.', timerSeconds: undefined },
        { instruction: 'Drizzle each slice before serving.', timerSeconds: undefined },
    ],
};

/** The ambiguity probe's title before it is scoped to a run: `<base> <runKey>`, whatever word made its lines. */
export const AMBIGUITY_PROBE_BASE_TITLE = 'Ambiguity Probe';

/**
 * What a live stage answered when asked to judge the ambiguity probe's candidate source lines against every `ambiguity`
 * word (`PROBE_CANDIDATES`): each line was bound to the word's food and left until the worker's verdict settled.
 * `recipes/ambiguityReview` needs EVERY pair AMBIGUOUS, so the probe may use only lines measured that way against every
 * word, and a new word or line is measured before it is used (`remoteProbeWords.test.ts` holds both lists to it).
 *
 * ⚠️ One run of an LLM's verdict per pair, not a rate: a pair that flips on a fresh key fails the reset by name.
 */
export const AMBIGUITY_GATE_MEASUREMENT = Object.freeze({
    measured: 'pr-91, 2026-10-20: each verdict settled within 35 s and held for 5 min',
    words: Object.freeze(['mirin', 'furikake', 'achiote', 'teriyaki', 'tzatziki', 'chutney']),
    ambiguousSourceLines: Object.freeze([
        '1 cup chicken stock',
        '2 tbsp cocoa powder',
        '2 tbsp rolled oats',
        '2 tbsp grated parmesan',
    ]),
    /** A line that read something other than AMBIGUOUS for at least one word, and why. */
    notAmbiguous: Object.freeze({
        '2 tbsp olive oil': 'RESOLVED against tzatziki, which is made with olive oil',
    }),
});

/**
 * The signer's recipe whose two lines the verification gate calls AMBIGUOUS (audit 2026-10-19, plan 013 C3; owner
 * decision "Seed it and run them"), made from the word `provision` chose for the `ambiguity` role. `recipes/ambiguityReview`
 * opens it, picks a match for one line in the detail's review, then picks for the other in the editor. Pure, and frozen.
 *
 * ## Why the food is a WORD chosen per run, not a fixed name
 *
 * The flow picks a USDA food in each leg, and a pick adopts its hit into the stage's catalog, which the search then hides
 * (ADR-0055 point 4). The fixed `apple sauce` ran out of shown USDA foods that way, and an Android and an iOS lane raced on
 * it. So the word is chosen and VERIFIED against the live search at provision (`remoteProbeWords.ts`, role `ambiguity`),
 * from platform-disjoint lists, and carried to the per-flow reset in the session state. There is no fallback to a
 * literal: a reset with no word fails.
 *
 * ## How an HTTP caller can make a line AMBIGUOUS
 *
 * It cannot say so. `AMBIGUOUS` is DERIVED at read (`resolveLineStatus`): the worker's verdict for the line is a
 * `contradicted` band, at `high` certainty, with the identity aspect in `disagree` (`identityReadingOf`). What the
 * caller controls is the input the verdict is made from. Each line is bound to the signer's authored food named
 * `foodName` while its `sourceLine` names a plainly different food, so the gate is asked "is this <word>?" of a line that
 * says chicken stock, and answers `disagree` with high certainty.
 *
 * ⚠️ The verdict is an LLM's, so `ensureAmbiguityProbe` waits for it and fails loudly when it does not come. It is keyed
 * by the line's content, so once a stage holds it, a re-created probe reads it at once.
 *
 * ⛔ Two lines, not one: each pick re-points ONE line, and the flow picks twice. ⛔ The source lines share no word with the
 * food: a source line that agrees with the food is `verified`, and a verified line is never AMBIGUOUS. The candidate
 * lists are held off those words by `remoteProbeWords.test.ts`. ⛔ Nor may a line name what a candidate is MADE of:
 * `2 tbsp olive oil` read RESOLVED against `tzatziki`. Every pair is one {@link AMBIGUITY_GATE_MEASUREMENT} measured.
 *
 * ⛔ NOT IN {@link SEED_WORLD}, and not in `manifest.recipes`. Every other flow asserts `^4 recipes$` on the signer's
 * library. `planWorldReset` therefore treats the probe as residue in every mode, BY ITS TITLE, which is why the title is
 * the manifest's and never carries the word. `reset --mode ambiguity` creates it AFTER the reconcile, for the one flow
 * that opens it. The pick is a real write (a new version with the line re-pointed), so the probe cannot be kept between
 * flows; the next reset deletes it.
 *
 * Private, because the review is the owner's alone and a public row would show up in every Discover rail.
 *
 * @param manifest - This run's world, for the probe's run-scoped title.
 * @param foodName - The ambiguity word: the signer's own food both lines are bound to, and the words the review's
 *   shortlist is searched for. Plain lowercase letters, because the flow puts it inside a Maestro pattern.
 * @returns The run-scoped probe.
 */
export function deriveAmbiguityProbe(
    manifest: Pick<FixtureManifest, 'ambiguityProbeTitle'>,
    foodName: string,
): FixtureRecipe {
    return Object.freeze({
        key: 'ambiguityProbe',
        owner: 'signer',
        baseTitle: AMBIGUITY_PROBE_BASE_TITLE,
        title: manifest.ambiguityProbeTitle,
        cuisine: 'American',
        description: 'A recipe with two lines to review.',
        visibility: 'private',
        servings: 2,
        prepTimeMinutes: 5,
        cookTimeMinutes: 5,
        totalTimeMinutes: 10,
        ingredients: Object.freeze([
            Object.freeze({ name: foodName, quantity: 1, unit: 'cup', sourceLine: '1 cup chicken stock' }),
            Object.freeze({ name: foodName, quantity: 2, unit: 'tbsp', sourceLine: '2 tbsp cocoa powder' }),
        ]),
        steps: Object.freeze([
            Object.freeze({ instruction: 'Stir the first line into the pot.', timerSeconds: undefined }),
            Object.freeze({ instruction: 'Stir the second line in.', timerSeconds: undefined }),
        ]),
    } as const);
}

/** The needs-review probe's title before it is scoped to a run: `<base> <runKey>`. */
export const NEEDS_REVIEW_PROBE_BASE_TITLE = 'Needs Review Probe';

/**
 * The food the needs-review probe's line is bound to. Plain letters, because the flow puts it inside a Maestro pattern
 * (`Needs review: <food>`). Unrelated to {@link NEEDS_REVIEW_SOURCE_LINE} on purpose: a line that disagrees with its food is
 * what a contradicted verdict is about.
 */
export const NEEDS_REVIEW_FOOD_NAME = 'Smoked Paprika';

/** What the cook wrote for the needs-review probe's one line; the row editor sheet shows it under "You wrote". */
export const NEEDS_REVIEW_SOURCE_LINE = '2 cups chicken stock';

/**
 * The signer's recipe whose one line reads NEEDS_REVIEW (`recipes/needsReviewJump`). Pure, and frozen.
 *
 * ## How an HTTP caller makes a line NEEDS_REVIEW
 *
 * It cannot say so. The status is DERIVED at read time (`resolveLineStatus`) from a stored `contradicted` verdict whose
 * identity reading is not `contradict` (a high-certainty identity contradiction is AMBIGUOUS, the pick surface). The verdict's
 * only writer is a Bedrock worker the LOCAL stack does not run, so `reset --mode needsReview` stores the row itself
 * (`ensureNeedsReviewProbe`), and ONLY against a local database (`requireLocalSeedTarget`). The line is bound to an authored
 * food and carries `sourceLine`, because a line with no food or no source text can have no verdict.
 *
 * ⛔ NOT IN {@link SEED_WORLD}, and not in `manifest.recipes`: every other flow asserts `^4 recipes$` on the signer's library,
 * so `planWorldReset` treats the probe as residue in every mode, BY ITS TITLE. Private, because the control is the owner's alone.
 *
 * @param manifest - This run's world, for the probe's run-scoped title.
 * @returns The run-scoped probe.
 */
export function deriveNeedsReviewProbe(manifest: Pick<FixtureManifest, 'needsReviewProbeTitle'>): FixtureRecipe {
    return Object.freeze({
        key: 'needsReviewProbe',
        owner: 'signer',
        baseTitle: NEEDS_REVIEW_PROBE_BASE_TITLE,
        title: manifest.needsReviewProbeTitle,
        cuisine: 'American',
        description: 'A recipe with one line to review.',
        visibility: 'private',
        servings: 2,
        prepTimeMinutes: 5,
        cookTimeMinutes: 5,
        totalTimeMinutes: 10,
        ingredients: Object.freeze([
            Object.freeze({
                name: NEEDS_REVIEW_FOOD_NAME,
                quantity: 2,
                unit: 'cup',
                sourceLine: NEEDS_REVIEW_SOURCE_LINE,
            }),
        ]),
        steps: Object.freeze([Object.freeze({ instruction: 'Stir it into the pot.', timerSeconds: undefined })]),
    } as const);
}

/**
 * How many filler recipes the LONG-library mode adds to the signer's three. A native recipe card is a full-bleed 4:3
 * image, so about one fits a phone screen: nine rows are several screens, enough for the list's header to scroll away.
 */
export const LIBRARY_FILLER_COUNT = 6;

/** The filler recipes' title before it is scoped to a run: `<base> N`, then `<base> N <runKey>`. */
const LIBRARY_FILLER_BASE_TITLE = 'Long Library Filler';

/** The tall recipe's title before it is scoped to a run: `<base> <runKey>`. `recipes/pinnedIngredients` opens it by that title. */
export const TALL_LIBRARY_RECIPE_BASE_TITLE = 'Tall Library Recipe';

/**
 * Twelve long steps. The pinned ingredients bar draws only once the ingredients card has scrolled ABOVE the top of the screen,
 * and every recipe in {@link SEED_WORLD} is too short for that: the lamb's card still ends 230 px below the top at the end of
 * its page on a 1080x2400 emulator. Twelve steps of two lines each put several screens under the card.
 */
const TALL_RECIPE_STEPS: readonly string[] = [
    'Heat the oven to 160 degrees and set a heavy pot on the hob over a medium flame until a drop of water spits when it lands, taking your time and keeping the heat gentle.',
    'Pat the ribs dry with paper towels and season them generously on every side, pressing the salt into the meat with your palm, taking your time and keeping the heat gentle.',
    'Brown the ribs in the pot in two batches, a few minutes on each side, until a deep crust forms, then move them to a plate, taking your time and keeping the heat gentle.',
    'Pour off most of the fat, add the shallots and cook them slowly, stirring now and then, until they are soft and just coloured.',
    'Stir in the garlic and thyme for a minute, then add the tomato paste and cook it until it darkens a shade and smells sweet, taking your time and keeping the heat gentle.',
    'Pour in the red wine, scrape the browned bits from the base of the pot and let the wine bubble until it has reduced by half, taking your time and keeping the heat gentle.',
    'Return the ribs to the pot with any juices from the plate, add enough stock to come two thirds of the way up the meat, taking your time and keeping the heat gentle.',
    'Bring the liquid to a simmer, lay a sheet of baking paper over the surface, cover the pot with its lid and slide it into the oven.',
    'Braise for two hours, turning the ribs once halfway, then check that the meat is nearly tender when pressed with a spoon, taking your time and keeping the heat gentle.',
    'Uncover the pot and cook for another thirty minutes so the top browns and the sauce thickens enough to coat the back of a spoon.',
    'Lift the ribs out onto a warm dish, skim the fat from the sauce and simmer it hard for a few minutes until glossy and rich, taking your time and keeping the heat gentle.',
    'Taste the sauce for salt and a squeeze of lemon, spoon it over the ribs and serve them at once with mash and something green.',
];

/**
 * What `recipes/collectionsPagination` pages through, oldest first: one target, then a full server page (20) of newer
 * fillers, so the list (newest first) puts the target on page 2. The flow names both literally.
 */
const PAGINATION_COLLECTION_NAMES: readonly string[] = Object.freeze([
    'Maestro pagination target',
    ...Array.from({ length: 20 }, () => 'Maestro pagination filler'),
]);

/**
 * The signer's filler recipes, for `reset --mode library` and `recipes/headerScrollsAway` alone.
 *
 * ⛔ NOT IN {@link SEED_WORLD}, and not in `manifest.recipes`. Every other flow asserts `^4 recipes$` on the signer's
 * library, so `planWorldReset` treats the fillers as residue in every mode but `library`, BY THEIR TITLES.
 *
 * Private, so none shows in a Discover rail, and one line each over a food the lamb already authors.
 *
 * @param runKey - This run's fixture scope.
 * @returns The run-scoped fillers, in creation order.
 */
function deriveLibraryFillers(runKey: string): readonly FixtureRecipe[] {
    const fillers = Array.from({ length: LIBRARY_FILLER_COUNT }, (_, index) =>
        Object.freeze({
            key: 'libraryFiller',
            owner: 'signer',
            baseTitle: `${LIBRARY_FILLER_BASE_TITLE} ${index + 1}`,
            title: runScopedTitle(`${LIBRARY_FILLER_BASE_TITLE} ${index + 1}`, runKey),
            cuisine: 'American',
            description: 'A recipe that only makes the library longer than a screen.',
            visibility: 'private',
            servings: 2,
            prepTimeMinutes: 5,
            cookTimeMinutes: 5,
            totalTimeMinutes: 10,
            ingredients: Object.freeze([Object.freeze({ name: 'Olive oil', quantity: 1, unit: 'tbsp' })]),
            steps: Object.freeze([Object.freeze({ instruction: 'Stir.', timerSeconds: undefined })]),
        } as const),
    );
    // The same set holds the tall recipe, so the one reset mode and its residue-by-title rule already cover it.
    const tall = Object.freeze({
        key: 'libraryFiller',
        owner: 'signer',
        baseTitle: TALL_LIBRARY_RECIPE_BASE_TITLE,
        title: runScopedTitle(TALL_LIBRARY_RECIPE_BASE_TITLE, runKey),
        cuisine: 'American',
        description: 'A recipe tall enough that its ingredients card scrolls off the screen.',
        visibility: 'private',
        servings: 4,
        prepTimeMinutes: 20,
        cookTimeMinutes: 150,
        totalTimeMinutes: 170,
        // Three different names: two identical lines would be ticked together on a device.
        ingredients: Object.freeze([
            Object.freeze({ name: 'Short ribs', quantity: 2, unit: 'kg' }),
            Object.freeze({ name: 'Red wine', quantity: 1, unit: 'cup' }),
            Object.freeze({ name: 'Tomato paste', quantity: 3, unit: 'tbsp' }),
        ]),
        steps: Object.freeze(
            TALL_RECIPE_STEPS.map((instruction) => Object.freeze({ instruction, timerSeconds: undefined })),
        ),
    } as const);

    return Object.freeze([...fillers, tall]);
}

/**
 * The signer's cooking recipe, for `reset --mode cooking` and the cooking-mode Maestro flow alone.
 *
 * Steps 1 and 2 each split into two lines, so the flow ticks line 1 and sees the focus move, and step 1 holds "1 tbsp. olive
 * oil", a trap-table abbreviation the line splitter must NOT cut at, so the device run proves the
 * splitter on Hermes rather than a bare full stop. Step 3 is one line. The text is written for this fixture.
 *
 * ⛔ NOT IN {@link SEED_WORLD}, and not in `manifest.recipes`: every other flow counts the signer's library, so
 * `planWorldReset` treats it as residue in every mode but `cooking`, BY ITS TITLE. Private, so it is in no Discover rail;
 * published, so it can be cooked; its lines are foods the lamb already authors.
 *
 * @param runKey - This run's fixture scope.
 * @returns The run-scoped cooking recipe. Pure, and frozen.
 */
function deriveCookingRecipe(runKey: string): FixtureRecipe {
    return Object.freeze({
        key: 'cooking',
        owner: 'signer',
        baseTitle: COOKING_RECIPE_BASE_TITLE,
        title: runScopedTitle(COOKING_RECIPE_BASE_TITLE, runKey),
        cuisine: 'Mediterranean',
        description: 'A lemon and garlic tray bake, cooked step by step.',
        visibility: 'private',
        servings: 2,
        prepTimeMinutes: 10,
        cookTimeMinutes: 25,
        totalTimeMinutes: 35,
        ingredients: Object.freeze([
            Object.freeze({ name: 'Olive oil', quantity: 1, unit: 'tbsp' }),
            Object.freeze({ name: 'Lemon', quantity: 1, unit: undefined }),
            Object.freeze({ name: 'Garlic', quantity: 2, unit: 'clove' }),
        ]),
        steps: Object.freeze([
            Object.freeze({
                instruction:
                    'Heat the oven to 200 degrees. Rub 1 tbsp. olive oil over a roasting tray and warm it for 1 minute.',
                timerSeconds: 60,
            }),
            Object.freeze({
                instruction:
                    'Slice the lemon and crush the garlic. Spread both over the tray and roast for 20 minutes.',
                timerSeconds: undefined,
            }),
            Object.freeze({ instruction: 'Rest the tray for 5 minutes before serving.', timerSeconds: 300 }),
        ]),
    } as const);
}

/**
 * The signer's recipe with two IDENTICAL lines, for `reset --mode cooking` and the line-ticks Maestro flow alone
 * (ADR-0096, #155): the flow ticks the first line and asserts that the second stays unticked, then reopens the recipe.
 *
 * The two lines have the same name, quantity and unit, so they bind to one food and share one content digest. They
 * differ only by their order.
 *
 * ⛔ NOT IN {@link SEED_WORLD}, and not in `manifest.recipes`, for the reason {@link deriveCookingRecipe} gives.
 *
 * @param runKey - This run's fixture scope.
 * @returns The run-scoped twin-lines recipe. Pure, and frozen.
 */
function deriveTwinLinesRecipe(runKey: string): FixtureRecipe {
    const butter = Object.freeze({ name: 'Butter', quantity: 1, unit: 'tbsp' });

    return Object.freeze({
        key: 'twinLines',
        owner: 'signer',
        baseTitle: TWIN_LINES_RECIPE_BASE_TITLE,
        title: runScopedTitle(TWIN_LINES_RECIPE_BASE_TITLE, runKey),
        cuisine: 'Mediterranean',
        description: 'Toast with butter twice, once for the pan and once for the top.',
        visibility: 'private',
        servings: 2,
        prepTimeMinutes: 5,
        cookTimeMinutes: 5,
        totalTimeMinutes: 10,
        ingredients: Object.freeze([butter, butter]),
        steps: Object.freeze([
            Object.freeze({
                instruction: 'Melt the first butter in a pan and toast the bread.',
                timerSeconds: undefined,
            }),
            Object.freeze({ instruction: 'Spread the second butter on top.', timerSeconds: undefined }),
        ]),
    } as const);
}

/**
 * The fixed world. The names are plain letters and spaces, because the Maestro flow puts them inside a pattern, and they
 * share no word with any text another flow types.
 */
export const DOWNGRADED_OWNER_WORLD: {
    readonly recipe: FixtureRecipe;
    readonly collectionName: string;
} = Object.freeze({
    recipe: Object.freeze({
        key: 'downgradedStew',
        owner: 'downgradedOwner',
        baseTitle: 'Secret Stew',
        title: 'Secret Stew',
        cuisine: 'American',
        description: 'A stew only its cook may see.',
        visibility: 'private',
        servings: 4,
        prepTimeMinutes: 15,
        cookTimeMinutes: 45,
        totalTimeMinutes: 60,
        ingredients: [{ name: 'beef chuck', quantity: 1, unit: 'lb' }],
        steps: [
            { instruction: 'Brown the beef in a heavy pot.', timerSeconds: undefined },
            { instruction: 'Simmer until tender.', timerSeconds: undefined },
        ],
    } as const),
    collectionName: 'Secret Dinners',
});

/** What follows a seeded recipe's title in its card's accessible name, as a regular expression a flow appends. */
const ROW_NAME_SUFFIX = '(, .*)?';

/**
 * The accessible name of a seeded recipe's card: the run title, then the English status word the app speaks for its
 * state (a draft says Draft, a private recipe says Private, a public one adds nothing). Derived from the recipe's own
 * record, so changing what the recipe is seeded as changes the name with it. The English words are deliberately an
 * independent oracle of the app's messages (the e2e seed does not import the app), so a changed word fails a flow. Pure.
 *
 * @param recipe - A seeded recipe.
 * @returns "<title>, <word>", or the title alone for a public published recipe.
 */
function cardNameOf(recipe: FixtureRecipe): string {
    if (recipe.status === 'draft') {
        return `${recipe.title}, Draft`;
    }

    return recipe.visibility === 'private' ? `${recipe.title}, Private` : recipe.title;
}

/**
 * The env contract between this package, `runMaestroFlows.sh` and the flow YAML — ONE registry, so the
 * producer and the consumers cannot drift.
 *
 * `packages/tools/repoGuards/__tests__/maestroFixtureVariables.test.ts` asserts SET EQUALITY in both
 * directions: every `${E2E_…}` a flow interpolates is a key here, and every key here is referenced by at
 * least one flow. A variable nothing reads is a fixture nothing needs; a variable nothing supplies renders
 * as the literal text `${E2E_RECIPE_LAMB}` on screen and fails a flow for a reason that reads like an app
 * defect.
 */
export const FIXTURE_ENV_KEYS = {
    signInEmail: 'E2E_SIGNIN_EMAIL',
    signInPassword: 'E2E_SIGNIN_PASSWORD',
    coAuthorEmail: 'E2E_COAUTHOR_EMAIL',
    erasureEmail: 'E2E_ERASURE_EMAIL',
    probeIngredient: 'E2E_PROBE_INGREDIENT',
    // The run key alone. Every lane seeds its own public Herb Risotto, so Discover is searched for `Risotto <runKey>`,
    // which only this lane's risotto answers. Not the full title: the field would hold it and match it as a card.
    runKey: 'E2E_RUN_KEY',
    lamb: 'E2E_RECIPE_LAMB',
    // A card is named "<title>, <status word>" (the card's accessible name), and most seeded recipes are private or a
    // draft. A step that only navigates appends `rowSuffix` to the title; a check of the row asserts the whole `lambName`,
    // which `cardNameOf` derives from the lamb's own seeded status and visibility.
    rowSuffix: 'E2E_ROW_SUFFIX',
    lambName: 'E2E_RECIPE_LAMB_NAME',
    asparagus: 'E2E_RECIPE_ASPARAGUS',
    salad: 'E2E_RECIPE_SALAD',
    risotto: 'E2E_RECIPE_RISOTTO',
    privateFoodRecipe: 'E2E_RECIPE_PRIVATE_FOOD',
    privateFoodName: 'E2E_PRIVATE_FOOD_NAME',
    // The signer's multi-sentence cooking recipe, made by `reset --mode cooking` for the cooking-mode Maestro flow alone.
    cookingRecipe: 'E2E_RECIPE_COOKING',
    // The signer's recipe with two identical lines, made by `reset --mode cooking` for `recipes/detailLineTicks` alone.
    twinLinesRecipe: 'E2E_RECIPE_TWIN_LINES',
    // The signer's gate-AMBIGUOUS recipe, made by `reset --mode ambiguity` for `recipes/ambiguityReview` alone.
    ambiguityProbeRecipe: 'E2E_RECIPE_AMBIGUITY_PROBE',
    // The word that recipe's food and lines are named for; chosen and verified at provision, like the words below.
    ambiguityWord: 'E2E_AMBIGUITY_WORD',
    // The signer's NEEDS_REVIEW recipe, made by `reset --mode needsReview` for `recipes/needsReviewJump` alone — LOCAL only.
    needsReviewProbeRecipe: 'E2E_RECIPE_NEEDS_REVIEW_PROBE',
    // The food its one line is bound to (the control reads "Needs review: <food>"), and the line the cook wrote.
    needsReviewFood: 'E2E_NEEDS_REVIEW_FOOD',
    needsReviewSourceLine: 'E2E_NEEDS_REVIEW_SOURCE_LINE',
    capFoodPrefix: 'E2E_CAP_FOOD_PREFIX',
    // The remote-food probe words (owner ruling 2026-10-18): chosen and verified against the live search by `provision`
    // (`ensureRemoteProbeWords`), so they come from `provisioned.probeWords`, never from the run key.
    remoteAppendWord: 'E2E_REMOTE_APPEND_WORD',
    // The signer's own food `<append word> <run key>`, which the append story expects under "Your foods".
    remoteAppendFood: 'E2E_REMOTE_APPEND_FOOD',
    remoteChangeWord: 'E2E_REMOTE_CHANGE_WORD',
    // The word `ingredientCandidates.yaml` makes an UNRESOLVED line from; verified at provision to leave no unpurgeable root.
    unresolvedWord: 'E2E_UNRESOLVED_WORD',
    // `createAuthoredFood.yaml`'s name that nothing matches; verified at provision, not chosen.
    noMatchFood: 'E2E_NO_MATCH_FOOD',
    // The `roles` tier's users (plan 2026-10-14-009 D12), for `recipes/paidFeaturesByRole.yaml`. Read-only users with
    // no lease, so the same address on every run and shard; it comes from the roster, never a literal.
    roleDefaultEmail: 'E2E_ROLE_DEFAULT_EMAIL',
    roleAdminEmail: 'E2E_ROLE_ADMIN_EMAIL',
    rolePremiumEmail: 'E2E_ROLE_PREMIUM_EMAIL',
    roleVipEmail: 'E2E_ROLE_VIP_EMAIL',
    roleSuperuserEmail: 'E2E_ROLE_SUPERUSER_EMAIL',
    // The DOWNGRADED OWNER (plan 2026-10-14-009 T2), for `recipes/makePublicConfirm.yaml`: its address and the fixed names
    // of its private recipe and collection. Not run-scoped — it is ensured by CI (`ensureDowngradedWorld.ts`) and never reset.
    roleDowngradedEmail: 'E2E_ROLE_DOWNGRADED_EMAIL',
    downgradedRecipe: 'E2E_DOWNGRADED_RECIPE',
    downgradedCollection: 'E2E_DOWNGRADED_COLLECTION',
} as const;

/** A key of {@link FIXTURE_ENV_KEYS}. */
export type FixtureEnvKey = (typeof FIXTURE_ENV_KEYS)[keyof typeof FIXTURE_ENV_KEYS];

/** A recipe with its run-scoped title resolved. */
export interface FixtureRecipe extends FixtureRecipeDefinition {
    /** `<baseTitle> <runKey>` — unique to this run, so no anchored selector can match another run's row. */
    readonly title: string;
}

/** Everything one run's world is. Frozen: a manifest a caller can edit is a manifest that drifts. */
export interface FixtureManifest {
    readonly runKey: string;
    /** The Maestro platform whose pool lanes this manifest names; it scopes which erasure subjects may be written out. */
    readonly platform: MaestroPlatform;
    readonly signInEmail: string;
    readonly coAuthorEmail: string;
    readonly password: string;
    readonly probeIngredient: string;
    readonly recipes: readonly FixtureRecipe[];
    /** The co-author's public recipe bound to a private food. Kept apart from `recipes` — see {@link PRIVATE_FOOD_RECIPE}. */
    readonly privateFoodRecipe: FixtureRecipe;
    readonly privateFoodName: string;
    /**
     * The run-scoped title of the signer's gate-AMBIGUOUS recipe. Only the title: its lines are named for a word
     * `provision` chooses, which the run key cannot derive, so the recipe is {@link deriveAmbiguityProbe}'s.
     */
    readonly ambiguityProbeTitle: string;
    /** The run-scoped title of the signer's NEEDS_REVIEW recipe (`reset --mode needsReview`), kept out of `recipes` for the same reason. */
    readonly needsReviewProbeTitle: string;
    /** The signer's collections for `reset --mode collections`, oldest first — see {@link PAGINATION_COLLECTION_NAMES}. */
    readonly paginationCollectionNames: readonly string[];
    /** The signer's long-library fillers (`reset --mode library`). Kept apart from `recipes`, which every flow counts. */
    readonly libraryFillers: readonly FixtureRecipe[];
    /** The signer's multi-sentence cooking recipe (`reset --mode cooking`). Kept apart from `recipes`, which every flow counts. */
    readonly cookingRecipe: FixtureRecipe;
    /** The signer's recipe with two identical lines (`reset --mode cooking`), kept apart from `recipes` as above. */
    readonly twinLinesRecipe: FixtureRecipe;
    /** `<CAP_FOOD_BASE_NAME> <runKey>` — what the cap flow types, and the start of every name in `capFoodNames`. */
    readonly capFoodPrefix: string;
    /** The signer's cap foods, `<capFoodPrefix> N` — see {@link CAP_FOOD_BASE_NAME}. */
    readonly capFoodNames: readonly string[];
}

/**
 * The run-scoped name of a fixture: a seeded recipe's title, or the cap foods' prefix.
 *
 * ⚠️ The run key goes at the END, not the front. Every flow that matches a title unanchored does so as a
 * SUBSTRING, and several scroll to a row by its leading words — a prefix would break every one of them,
 * while a suffix leaves the base title matchable and still makes the full string unique to this run. Pure.
 */
export function runScopedTitle(baseTitle: string, runKey: string): string {
    return `${baseTitle} ${runKey}`;
}

/**
 * Derive this run's world. Pure and deterministic: the same run key produces a byte-identical manifest in
 * `provision` and in each of the ~35 `reset` processes, which is what lets separate commands agree on what the
 * world should be without passing it between them.
 *
 * ⚠️ The ERASURE subject is deliberately not part of it. Each real erasure destroys its pool slot for good, so
 * which slot a run erases is decided at lease time by what still exists (`firstAvailableSlot`), not derivable
 * from anything a reset process knows — see {@link manifestToEnvLines}.
 *
 * ⛔ `platform` AND `shard` ARE REQUIRED, and neither may acquire a default. `signInEmail` is the address the DEVICE types into
 * the login form, so a shard whose manifest named another shard's signer would drive its emulator as that
 * shard's user while its API session was its own — the two shards would then delete each other's recipes
 * through the per-flow reset. A default is a decision made silently for every caller that had not thought
 * about it; a required parameter turns every call site into a place where somebody did.
 *
 * @param runKey - This run's fixture scope (already shard-scoped by `deriveRunKey`).
 * @param platform - The Maestro platform whose pool lanes the manifest names (they are separate per platform).
 * @param shard - The 1-based Maestro shard whose identities the manifest names.
 */
export function deriveFixtureManifest(runKey: string, platform: MaestroPlatform, shard: number): FixtureManifest {
    const capFoodPrefix = runScopedTitle(CAP_FOOD_BASE_NAME, runKey);

    return Object.freeze({
        runKey,
        platform,
        signInEmail: maestroSlotForShard('signer', platform, shard).email,
        coAuthorEmail: maestroSlotForShard('coauthor', platform, shard).email,
        // The pool's password-bearing slots are created with it; the flows type it.
        password: POOL_PASSWORD,
        probeIngredient: UNATTACHED_PROBE_INGREDIENT,
        privateFoodRecipe: Object.freeze({
            ...PRIVATE_FOOD_RECIPE,
            title: runScopedTitle(PRIVATE_FOOD_RECIPE.baseTitle, runKey),
        }),
        privateFoodName: PRIVATE_FOOD_NAME,
        ambiguityProbeTitle: runScopedTitle(AMBIGUITY_PROBE_BASE_TITLE, runKey),
        needsReviewProbeTitle: runScopedTitle(NEEDS_REVIEW_PROBE_BASE_TITLE, runKey),
        libraryFillers: deriveLibraryFillers(runKey),
        paginationCollectionNames: PAGINATION_COLLECTION_NAMES,
        cookingRecipe: deriveCookingRecipe(runKey),
        twinLinesRecipe: deriveTwinLinesRecipe(runKey),
        capFoodPrefix,
        capFoodNames: Object.freeze(
            Array.from({ length: MAX_SEARCH_FOOD_FILTERS }, (_, index) => `${capFoodPrefix} ${index + 1}`),
        ),
        recipes: Object.freeze(
            SEED_WORLD.map((definition) =>
                Object.freeze({ ...definition, title: runScopedTitle(definition.baseTitle, runKey) }),
            ),
        ),
    });
}

/**
 * The manifest as `KEY=VALUE` lines — the same stdout contract the retired `provisionSignInFixture` established, reused
 * rather than replaced by a JSON one, so a shell reads it with `IFS='=' read` and nothing parses prose.
 *
 * Pure, and the ONLY place a manifest becomes environment: a second formatter would be a second answer to
 * "what does the flow see".
 *
 * @param manifest - This run's world.
 * @param provisioned - What `provision` decided at run time and the run key cannot derive. REQUIRED, with no default, and
 *     a parameter object so a call site names each part:
 *     - `erasureEmail`: the subject `provision` leased, or `null` on a shard that leases none — only a platform's
 *       erasure shard does (`maestroErasureSlots`). `null` omits the key, and a default would decide that silently for
 *       a caller that had not thought about which shard it is.
 *     - `probeWords`: the remote-food words `ensureRemoteProbeWords` chose and verified against the live search.
 */
export function manifestToEnvLines(
    manifest: FixtureManifest,
    provisioned: {
        readonly erasureEmail: string | null;
        readonly probeWords: ProvisionedProbeWords;
    },
): readonly string[] {
    const { erasureEmail, probeWords } = provisioned;

    // ⛔ `accountErasure.yaml` REALLY erases whoever this names. Anything but a consumable pool slot of THIS manifest's
    // platform — the signer every later flow signs in as, an address off the roster, or the OTHER platform's subject,
    // which a different job holds the lane for — is refused here, before it reaches a flow.
    if (
        erasureEmail !== null &&
        !maestroErasureSlots(manifest.platform, MAESTRO_ERASURE_SHARD).some(
            (slot) => slot.email === erasureEmail.toLowerCase(),
        )
    ) {
        throw new Error(
            `${erasureEmail} is not a consumable maestro pool slot of this platform (${manifest.platform}), so no flow may erase it`,
        );
    }

    const byKey = new Map(manifest.recipes.map((recipe) => [recipe.key, recipe.title]));
    const lamb = manifest.recipes.find((recipe) => recipe.key === 'lamb');

    // An empty title would make a row pattern match anything, so every not-visible check would pass.
    if (lamb === undefined || lamb.title === '') {
        throw new Error('the manifest has no lamb recipe, so no flow can name its list row');
    }

    return [
        `${FIXTURE_ENV_KEYS.signInEmail}=${manifest.signInEmail}`,
        `${FIXTURE_ENV_KEYS.signInPassword}=${manifest.password}`,
        `${FIXTURE_ENV_KEYS.coAuthorEmail}=${manifest.coAuthorEmail}`,
        ...(erasureEmail === null ? [] : [`${FIXTURE_ENV_KEYS.erasureEmail}=${erasureEmail}`]),
        `${FIXTURE_ENV_KEYS.probeIngredient}=${manifest.probeIngredient}`,
        `${FIXTURE_ENV_KEYS.runKey}=${manifest.runKey}`,
        `${FIXTURE_ENV_KEYS.lamb}=${lamb.title}`,
        `${FIXTURE_ENV_KEYS.rowSuffix}=${ROW_NAME_SUFFIX}`,
        `${FIXTURE_ENV_KEYS.lambName}=${cardNameOf(lamb)}`,
        `${FIXTURE_ENV_KEYS.asparagus}=${byKey.get('asparagus') ?? ''}`,
        `${FIXTURE_ENV_KEYS.salad}=${byKey.get('salad') ?? ''}`,
        `${FIXTURE_ENV_KEYS.risotto}=${byKey.get('risotto') ?? ''}`,
        `${FIXTURE_ENV_KEYS.privateFoodRecipe}=${manifest.privateFoodRecipe.title}`,
        `${FIXTURE_ENV_KEYS.privateFoodName}=${manifest.privateFoodName}`,
        `${FIXTURE_ENV_KEYS.cookingRecipe}=${manifest.cookingRecipe.title}`,
        `${FIXTURE_ENV_KEYS.twinLinesRecipe}=${manifest.twinLinesRecipe.title}`,
        `${FIXTURE_ENV_KEYS.ambiguityProbeRecipe}=${manifest.ambiguityProbeTitle}`,
        `${FIXTURE_ENV_KEYS.ambiguityWord}=${probeWords.ambiguityWord}`,
        `${FIXTURE_ENV_KEYS.needsReviewProbeRecipe}=${manifest.needsReviewProbeTitle}`,
        `${FIXTURE_ENV_KEYS.needsReviewFood}=${NEEDS_REVIEW_FOOD_NAME}`,
        `${FIXTURE_ENV_KEYS.needsReviewSourceLine}=${NEEDS_REVIEW_SOURCE_LINE}`,
        `${FIXTURE_ENV_KEYS.capFoodPrefix}=${manifest.capFoodPrefix}`,
        `${FIXTURE_ENV_KEYS.remoteAppendWord}=${probeWords.appendWord}`,
        `${FIXTURE_ENV_KEYS.remoteAppendFood}=${probeWords.appendFood}`,
        `${FIXTURE_ENV_KEYS.remoteChangeWord}=${probeWords.changeWord}`,
        `${FIXTURE_ENV_KEYS.unresolvedWord}=${probeWords.unresolvedWord}`,
        `${FIXTURE_ENV_KEYS.noMatchFood}=${probeWords.noMatchFood}`,
        `${FIXTURE_ENV_KEYS.roleDefaultEmail}=${slotFor('roles', ROLE_LANE_IDS.default).email}`,
        `${FIXTURE_ENV_KEYS.roleAdminEmail}=${slotFor('roles', ROLE_LANE_IDS.admin).email}`,
        `${FIXTURE_ENV_KEYS.rolePremiumEmail}=${slotFor('roles', ROLE_LANE_IDS.premium).email}`,
        `${FIXTURE_ENV_KEYS.roleVipEmail}=${slotFor('roles', ROLE_LANE_IDS.vip).email}`,
        `${FIXTURE_ENV_KEYS.roleSuperuserEmail}=${slotFor('roles', ROLE_LANE_IDS.superuser).email}`,
        `${FIXTURE_ENV_KEYS.roleDowngradedEmail}=${slotFor('roles', DOWNGRADED_OWNER_LANE_ID).email}`,
        `${FIXTURE_ENV_KEYS.downgradedRecipe}=${DOWNGRADED_OWNER_WORLD.recipe.title}`,
        `${FIXTURE_ENV_KEYS.downgradedCollection}=${DOWNGRADED_OWNER_WORLD.collectionName}`,
    ];
}
