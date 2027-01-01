/**
 * The impure half: read the signer's library, and carry out a {@link WorldResetPlan}.
 *
 * Everything here goes through the typed clients — `RecipeServiceClient`, and `FoodServiceClient` for the one call an
 * authored fixture food makes there — which already own URL shape, token attachment, zod parsing and status mapping.
 * They ARE the adapters; nothing here invents a port over them. The food helpers take a `Pick` of each — the clients'
 * own signatures, no new shape — so their refusals can be unit-tested against fakes.
 *
 * ⚠️ WRITES ARE ISSUED SERIALLY AND BOUNDED. The recipe service throttles writes at 30/min PER USER
 * (`throttle.config.ts`), and the worst reset — the one after `collectionsPagination` leaves 21
 * collections — is a burst of two dozen deletes. Discovering that ceiling on a fifty-minute emulator job is
 * the kind of failure that reads like an app defect, so the pacing is explicit rather than hopeful.
 */
import { setTimeout as delay } from 'node:timers/promises';

import {
    isFetchUnavailableError,
    type CreateAuthoredFoodInput,
    type CreateAuthoredFoodResult,
    type FoodServiceClient,
} from '@kitchensink/food-service-client';
import { PUBLIC_CONFIRMATION_FOR_API_WRITERS } from '@kitchensink/recipe-core';
import type { RecipeServiceClient } from '@kitchensink/recipe-service-client';
import pRetry from 'p-retry';

import type { FixtureRecipe } from './fixtureManifest.js';
import {
    isIntactPrivateFoodRecipe,
    planPrivateFoodRecipe,
    type PrivateFoodRecipePlan,
    type PrivateFoodRecipeRow,
    type WorldResetPlan,
    type WorldSnapshot,
} from './worldResetPlan.js';

/** How many recipes/collections to ask for per page when snapshotting. */
const PAGE_SIZE = 100;

/**
 * Everything the signer currently owns.
 *
 * Paged deliberately: `collectionsPagination` leaves 21 collections and a flow that created more would go
 * unseen by a single unpaged read, so the reset would leave them behind and the NEXT run would inherit them.
 *
 * @sideEffect Two paged reads against the recipe service.
 */
export async function readWorld(client: RecipeServiceClient): Promise<WorldSnapshot> {
    const recipes = await readRecipes(client);
    const collections: { id: string }[] = [];

    for (let page = 1; ; page += 1) {
        const answer = await client.listCollections({ page, pageSize: PAGE_SIZE });
        collections.push(...answer.data.map((collection) => ({ id: collection.id })));

        if (!answer.hasMore) {
            break;
        }
    }

    return { recipes, collections };
}

/**
 * Every recipe the caller owns, every page of it.
 *
 * @sideEffect One paged read against the recipe service.
 */
export async function readRecipes(client: Pick<RecipeServiceClient, 'listRecipes'>): Promise<WorldSnapshot['recipes']> {
    const recipes: WorldSnapshot['recipes'][number][] = [];

    for (let page = 1; ; page += 1) {
        const answer = await client.listRecipes({ page, pageSize: PAGE_SIZE });
        recipes.push(
            ...answer.data.map((recipe) => ({ id: recipe.id, title: recipe.title, visibility: recipe.visibility })),
        );

        if (!answer.hasMore) {
            return recipes;
        }
    }
}

/**
 * Declare every ingredient name in the given recipes, once per name, and return the binding each one got.
 *
 * ⛔ THE MAP IS A PER-CALL MEMO, AND IT IS THE ONLY DEDUP THERE IS. `POST /api/v1/ingredients` declares a name as
 * the cook wrote it, and declared names NEVER converge (plan 002): two calls with one name answer two different
 * ids. So a name three recipes share is declared once and all three lines point at that one binding — and a
 * second call (the next reset) declares it again, under a new id. Nothing here is idempotent across calls, and
 * nothing needs to be: a recipe only ever needs SOME binding that carries its line's name.
 *
 * The seeded recipes use declared names on purpose — their lines render the names the flows assert, and a
 * declared name has no food id, so no seeded recipe can ever match the food-keyed discovery filter.
 *
 * @sideEffect Declares one ingredient per distinct name.
 */
export async function ensureIngredients(
    client: RecipeServiceClient,
    recipes: readonly FixtureRecipe[],
): Promise<ReadonlyMap<string, string>> {
    const names = [...new Set(recipes.flatMap((recipe) => recipe.ingredients.map((line) => line.name)))];
    const resolved = new Map<string, string>();

    for (const name of names) {
        const ingredient = await client.createIngredient(name);
        resolved.set(name, ingredient.id);
    }

    return resolved;
}

/** The two calls an authored fixture food needs: food creates it, and recipe binds it. */
export interface ProbeFoodClients {
    readonly food: Pick<FoodServiceClient, 'createAuthoredFood'>;
    readonly recipe: Pick<RecipeServiceClient, 'addIngredientByFood'>;
}

/** A fixture food's binding, as recipe's `by-food` answers it. */
type FoodBinding = Awaited<ReturnType<ProbeFoodClients['recipe']['addIngredientByFood']>>;

/**
 * The per-100g macros every fixture food is authored with: USDA's white all-purpose wheat flour, rounded. The route
 * requires macros; nothing a flow asserts reads them.
 */
export const PROBE_FOOD_MACROS: CreateAuthoredFoodInput['macros'] = {
    calories: 364,
    proteinG: 10.3,
    carbsG: 76.3,
    fatG: 1,
};

/**
 * Make the discovery probe a FOOD the caller can filter by, and return its binding.
 *
 * ⛔ WHY A FOOD, and why the caller's OWN food. The discovery filter keys on a food id (plan 002 R45), and a
 * declared name has none, so it can never be picked. The probe is authored rather than taken from the USDA
 * catalog because the flow taps it by its exact NAME (`Filter by ${E2E_PROBE_INGREDIENT}`) and the typeahead
 * names a hit from food: an authored food keeps the name it was given, while a catalog food carries USDA's
 * description. Authoring it also keeps it private to the signer — so no other user's recipe can ever bind it,
 * which is what keeps the flow's "No matching recipes" true — and inside the slot's own data, which `resetPool`
 * purges before and after the run. A catalog food is kept by owner ruling and cannot be reclaimed.
 *
 * @param clients - Clients authenticated as the identity the device signs in as.
 * @param name - The probe's name, exactly as the flow types and taps it (`Filter by ${name}`).
 * @param retry - The bound on a busy answer to the create; tests shrink it.
 * @returns The food-backed binding.
 * @throws {Error} As {@link ensureAuthoredFood} does.
 * @sideEffect May author one food, and binds it.
 */
export async function ensureProbeFood(
    clients: ProbeFoodClients,
    name: string,
    retry: AuthoredFoodRetry = DEFAULT_AUTHORED_FOOD_RETRY,
): Promise<FoodBinding> {
    return ensureAuthoredFood(clients, name, 'the discovery probe', retry);
}

/**
 * Make each of the cap foods a food the caller can filter by, one at a time, and return their bindings in order.
 *
 * Serial, so a refusal stops before the next food is authored and the write throttle sees no burst.
 *
 * @param clients - Clients authenticated as the identity the device signs in as.
 * @param names - `manifest.capFoodNames` — see `CAP_FOOD_BASE_NAME`.
 * @param retry - The bound on a busy answer to each create; tests shrink it.
 * @returns The food-backed bindings, one per name.
 * @throws {Error} As {@link ensureAuthoredFood} does, for the first name it refuses.
 * @sideEffect May author up to one food per name, and binds each.
 */
export async function ensureCapFoods(
    clients: ProbeFoodClients,
    names: readonly string[],
    retry: AuthoredFoodRetry = DEFAULT_AUTHORED_FOOD_RETRY,
): Promise<readonly FoodBinding[]> {
    const foods: FoodBinding[] = [];

    for (const name of names) {
        foods.push(await ensureAuthoredFood(clients, name, 'a cap food', retry));
    }

    return foods;
}

/** The bound on how long {@link ensureAuthoredFood} keeps asking while food answers that it is busy. */
export interface AuthoredFoodRetry {
    /** Retries after the first attempt, so `retries + 1` attempts in all. */
    readonly retries: number;
    /** The first backoff in milliseconds; it doubles each retry, with jitter. */
    readonly minTimeoutMs: number;
    /** The longest single backoff, and the ceiling on a `Retry-After` food names. */
    readonly maxTimeoutMs: number;
}

/**
 * Five attempts, backing off 1s, 2s, 4s, 8s (each up to twice that with jitter), so the waits total 15s to 30s and,
 * with a request timeout per attempt, stay well under a minute. Thirteen Maestro shards provision at once, and food's
 * busy window is a short shed rather than an outage: a few spaced, jittered tries clear it, while a longer bound would
 * only hide a food service that is really down behind a slow job. Jitter matters here, since the shards start together
 * and would otherwise retry together.
 */
const DEFAULT_AUTHORED_FOOD_RETRY: AuthoredFoodRetry = { retries: 4, minTimeoutMs: 1_000, maxTimeoutMs: 8_000 };

/**
 * The authoring create, with the probe's macros.
 *
 * @sideEffect May author one food.
 */
const createProbeFood = (clients: Pick<ProbeFoodClients, 'food'>, name: string): Promise<CreateAuthoredFoodResult> =>
    clients.food.createAuthoredFood({ name, macros: PROBE_FOOD_MACROS });

/**
 * One authoring write to food, retried on "food is not usably available" and nothing else (see
 * {@link ensureAuthoredFood}). A busy answer means food did not act, so a repeat is safe. A transport failure may have
 * acted: a repeated create answers the same food, and a repeated withdraw answers `404`, which fails loudly.
 *
 * @sideEffect Calls food. Sleeps between retries.
 */
async function whileFoodBusy<T>(write: () => Promise<T>, retry: AuthoredFoodRetry): Promise<T> {
    return pRetry(write, {
        retries: retry.retries,
        minTimeout: retry.minTimeoutMs,
        maxTimeout: retry.maxTimeoutMs,
        shouldRetry: ({ error }) => isFetchUnavailableError(error),
        onFailedAttempt: async ({ error, retryDelay }) => {
            // p-retry sleeps `retryDelay` itself; only the part of the hint it does not already cover is added.
            const hintMs = isFetchUnavailableError(error) ? (error.retryAfterSeconds ?? 0) * 1000 : 0;
            const extraMs = Math.min(hintMs, retry.maxTimeoutMs) - retryDelay;

            if (extraMs > 0) {
                await delay(extraMs);
            }
        },
    });
}

/**
 * Bind an authored food through recipe's `by-food`, refusing one that is not a food or has another name.
 *
 * @sideEffect Binds the food.
 */
async function bindAuthoredFood(
    clients: Pick<ProbeFoodClients, 'recipe'>,
    authored: CreateAuthoredFoodResult,
    name: string,
    label: string,
): Promise<FoodBinding> {
    const food = await clients.recipe.addIngredientByFood(
        authored.kind === 'created' ? authored.food.id : authored.existingId,
    );

    if (food.foodId === undefined) {
        throw new Error(`e2e-seed: ${label} "${name}" came back with no food id, so it is not a food`);
    }

    if (food.name !== name) {
        throw new Error(
            `e2e-seed: ${label} is named "${food.name}", not "${name}" — a flow looks for it by that exact name`,
        );
    }

    return food;
}

/**
 * Author a food as the caller at food, or take the one they already authored under `name`, and bind it.
 *
 * Food answers a name the caller already authored with the EXISTING food's id. Either food is bound through recipe's
 * `by-food`, which converges on its one shared binding: food's create makes a food, never a binding.
 *
 * ⛔ THE CREATE IS RETRIED ON "FOOD IS NOT USABLY AVAILABLE" AND NOTHING ELSE. Food sheds load with a `503`
 * (`SourceBusyError`, plan 002 S5), and CI run 39438589869 (iOS Maestro shard 4) lost its whole shard to one such
 * answer because 13 shards provision at once. Retrying is safe because the create is idempotent by name: a repeat of
 * a create that did commit (a dropped socket, a timeout) is answered with `authored.kind !== 'created'` and the
 * existing food's id, so a retry can never make a second food. Every other error is the service's own answer (a
 * `400`, a `401`) and a retry would only hide it, so it surfaces at once. A `Retry-After` food names is honoured,
 * capped at the retry bound's longest backoff.
 *
 * @param clients - Clients authenticated as the food's author.
 * @param name - The food's name, exactly as a flow looks for it.
 * @param label - What the food is for, to name it in an error (`the discovery probe`).
 * @param retry - The bound on a busy answer.
 * @returns The food-backed binding.
 * @throws {Error} The busy error, once the bound is spent; any other error from food or recipe as it came; or an
 *   `Error` when the result carries no food id, or a name other than `name`. A flow finds these foods by their
 *   exact name, so either would fail it on a step that reads like an app defect.
 * @sideEffect May author one food, and binds it. Sleeps between retries.
 */
export async function ensureAuthoredFood(
    clients: ProbeFoodClients,
    name: string,
    label: string,
    retry: AuthoredFoodRetry = DEFAULT_AUTHORED_FOOD_RETRY,
): Promise<FoodBinding> {
    const authored = await whileFoodBusy(() => createProbeFood(clients, name), retry);

    return bindAuthoredFood(clients, authored, name, label);
}

/** The calls the private-food recipe needs: its food's, and the recipe routes that keep the recipe. */
export interface PrivateFoodRecipeClients extends ProbeFoodClients {
    readonly recipe: Pick<
        RecipeServiceClient,
        'addIngredientByFood' | 'listRecipes' | 'getRecipeById' | 'deleteRecipe' | 'createRecipe'
    >;
}

/**
 * Make the co-author's private-food recipe exist TOGETHER WITH its food, and return the recipe's id.
 *
 * ⛔ THE FOOD FIRST, THEN THE RECIPE, AND NEVER A CHECK ON THE TITLE ALONE. The food is authored (or re-bound)
 * before the library is read, so its binding is the one it has NOW; a row is kept only if its line points at that
 * binding (`planPrivateFoodRecipe`). If a purge removed the food but kept the recipe, the old row's line points at a
 * binding whose food is gone — it reads `FOOD_REMOVED`, not private — so the row is deleted and the recipe created
 * again, bound to the food as it is now.
 *
 * Clean-up is not done here: the recipe and the food both belong to the co-author's pool slot, and `resetPool`
 * purges that slot's recipes and authored foods before and after the run. The signer's clone of the recipe is
 * residue to the signer's per-flow reset, which deletes any title the manifest does not name.
 *
 * @param clients - Clients authenticated as the CO-AUTHOR: the food's author and the recipe's owner.
 * @param recipe - The run-scoped fixture (`manifest.privateFoodRecipe`).
 * @param foodName - The private food its line is bound to (`manifest.privateFoodName`).
 * @returns The recipe's id, and the plan that was carried out.
 * @throws {Error} When the food is not a food or has another name, or when the recipe the service created does not
 *   come back bound to the food. Each would make the flow fail on a line that reads like an app defect.
 * @sideEffect May author a food; may delete and create the co-author's recipes.
 */
export async function ensurePrivateFoodRecipe(
    clients: PrivateFoodRecipeClients,
    recipe: FixtureRecipe,
    foodName: string,
): Promise<{ readonly recipeId: string; readonly plan: PrivateFoodRecipePlan }> {
    const binding = await ensureAuthoredFood(clients, foodName, 'the private food');
    const client = clients.recipe;
    const rows: PrivateFoodRecipeRow[] = [];

    for (const row of await readRecipes(client)) {
        if (row.title !== recipe.title) {
            continue;
        }

        const detail = await client.getRecipeById(row.id);
        rows.push({
            id: row.id,
            visibility: row.visibility,
            lineBindingIds: detail.ingredients.map((line) => line.ingredientId),
        });
    }

    const plan = planPrivateFoodRecipe(rows, recipe, binding.id);

    for (const id of plan.deleteRecipeIds) {
        await client.deleteRecipe(id);
    }

    if (plan.action === 'keep') {
        return { recipeId: plan.recipeId, plan };
    }

    const created = await client.createRecipe(toCreateRequest(recipe, new Map([[foodName, binding.id]])));
    const lineBindingIds = created.ingredients.map((line) => line.ingredientId);

    if (!isIntactPrivateFoodRecipe({ visibility: created.visibility, lineBindingIds }, recipe, binding.id)) {
        throw new Error(
            `e2e-seed: "${recipe.title}" came back not bound to the private food's binding ${binding.id} ` +
                `(its lines point at: ${lineBindingIds.join(', ') || 'nothing'})`,
        );
    }

    return { recipeId: created.id, plan };
}

/**
 * Turn a manifest recipe into the create request the wire schema accepts.
 *
 * ⛔ `unit` is OMITTED, never `''`. The write schema rejects the empty string so that "unitless" has exactly
 * one representation — which is the asymmetry `seed.ts` deliberately exercises from the database side.
 *
 * Pure.
 */
export function toCreateRequest(
    recipe: FixtureRecipe,
    ingredientIds: ReadonlyMap<string, string>,
): Parameters<RecipeServiceClient['createRecipe']>[0] {
    return {
        title: recipe.title,
        description: recipe.description,
        visibility: recipe.visibility,
        ...(recipe.visibility === 'public' ? { publicConfirmation: PUBLIC_CONFIRMATION_FOR_API_WRITERS } : {}),
        ...(recipe.status === undefined ? {} : { status: recipe.status }),
        servings: recipe.servings,
        prepTimeMinutes: recipe.prepTimeMinutes,
        cookTimeMinutes: recipe.cookTimeMinutes,
        totalTimeMinutes: recipe.totalTimeMinutes,
        cuisine: recipe.cuisine,
        ingredients: recipe.ingredients.map((line) => ({
            ingredientId: ingredientIds.get(line.name) ?? '',
            quantity: { kind: 'exact' as const, value: line.quantity },
            ...(line.unit === undefined ? {} : { unit: line.unit }),
            // Audit 2026-10-19, C3: only the ambiguity probe sets one; the gate judges the bound food against it.
            ...(line.sourceLine === undefined ? {} : { sourceLine: line.sourceLine }),
        })),
        steps: recipe.steps.map((step) => ({
            instruction: step.instruction,
            ...(step.timerSeconds === undefined ? {} : { timerSeconds: step.timerSeconds }),
        })),
    };
}

/** The calls the ambiguity probe needs: its food's, and the recipe routes that create it and read the verdict back. */
export interface AmbiguityProbeClients extends ProbeFoodClients {
    readonly food: Pick<FoodServiceClient, 'createAuthoredFood' | 'deleteAuthoredFood'>;
    readonly recipe: Pick<RecipeServiceClient, 'addIngredientByFood' | 'createRecipe' | 'getRecipeById'>;
}

/** How the verdict is waited on. Injected so a test spends no real time. */
export interface AmbiguityTiming {
    readonly intervalMs: number;
    /** How long the verdict may take, from the moment the recipe was created, before the reset fails. */
    readonly deadlineMs: number;
    readonly now: () => number;
    readonly sleep: (ms: number) => Promise<void>;
}

/**
 * Four minutes. A stage that has never judged these lines pays an SQS delivery, a cold worker Lambda and one model call
 * per line. A stage that has judged them before answers on the first read, because a verdict is keyed by the line's
 * content and outlives the recipe. Not longer: a worker that is down should be named, not absorbed into a job timeout.
 */
export const DEFAULT_AMBIGUITY_TIMING: AmbiguityTiming = {
    intervalMs: 3_000,
    deadlineMs: 4 * 60_000,
    now: () => Date.now(),
    sleep: (ms) => delay(ms),
};

/**
 * Create the signer's ambiguity probe and wait until the gate calls EVERY line AMBIGUOUS, then return the recipe's id.
 *
 * ⛔ The wait is part of the Command, not an option of it. A create answers before the worker has judged anything, so a
 * reset that stopped there would hand the flow a recipe with nothing to review, and the flow's red would read like an app
 * defect. A deadline that passes is an `Error` naming what each line read, which tells a worker that is down
 * (`PENDING_VERIFICATION`) from a verdict that came back as something else (`NEEDS_REVIEW`, or a line with no status).
 *
 * ⛔ EVERY line, not any: the flow picks twice, once per line.
 *
 * Does not delete an older probe: `planWorldReset` already did, as residue, before this runs.
 *
 * ⛔ THE FOOD IS MADE NEW EVERY RUN. The verifier's verdict is keyed by the bound food's id plus the line, and food
 * answers a name the signer already authored with the OLD food. On a stage whose database outlives the run (a `pr-{N}`
 * database survives Sandbox Down and Up, ADR-0006) the old food's id meant the old verdict was found, nothing was sent
 * to the verifier, and the lines read RESOLVED (run 42117856262, Android shard 7). So a food left over is WITHDRAWN
 * (`DELETE /api/v1/foods/{id}`, ADR-0029, which frees the name) and authored again, which gives a new id and one new
 * verifier call. A verdict is still an LLM's, so a new one can still come back as something other than AMBIGUOUS.
 *
 * @param clients - Clients authenticated as the SIGNER, the food's author and the recipe's owner.
 * @param recipe - The run-scoped fixture (`deriveAmbiguityProbe`).
 * @param foodName - The food both lines are bound to: the ambiguity word `provision` chose.
 * @param timing - How the verdict is waited on.
 * @param retry - How a busy food is retried, for the create and the withdraw alike.
 * @returns The recipe's id.
 * @throws {Error} When the food is not a food or has another name, or when the lines are not all AMBIGUOUS by the deadline.
 * @sideEffect May author and withdraw a food; creates one recipe; polls the recipe service.
 */
export async function ensureAmbiguityProbe(
    clients: AmbiguityProbeClients,
    recipe: FixtureRecipe,
    foodName: string,
    timing: AmbiguityTiming = DEFAULT_AMBIGUITY_TIMING,
    retry: AuthoredFoodRetry = DEFAULT_AUTHORED_FOOD_RETRY,
): Promise<string> {
    const label = 'the ambiguity probe food';
    const create = (): Promise<CreateAuthoredFoodResult> =>
        whileFoodBusy(() => createProbeFood(clients, foodName), retry);
    const first = await create();
    const authored =
        first.kind === 'created'
            ? first
            : await whileFoodBusy(() => clients.food.deleteAuthoredFood(first.existingId), retry).then(create);
    const binding = await bindAuthoredFood(clients, authored, foodName, label);
    const created = await clients.recipe.createRecipe(toCreateRequest(recipe, new Map([[foodName, binding.id]])));
    const startedAt = timing.now();
    let firstStatuses: readonly string[] | undefined;

    for (;;) {
        const detail = await clients.recipe.getRecipeById(created.id);
        const statuses = detail.ingredients.map((line) => line.resolutionStatus ?? 'none');
        firstStatuses ??= statuses;

        if (statuses.length === recipe.ingredients.length && statuses.every((status) => status === 'AMBIGUOUS')) {
            return created.id;
        }

        if (timing.now() - startedAt >= timing.deadlineMs) {
            throw new Error(
                `e2e-seed: "${recipe.title}" never read AMBIGUOUS on every line within ${timing.deadlineMs} ms ` +
                    `(its ${recipe.ingredients.length} lines read: ${statuses.join(', ') || 'no lines'}). ` +
                    'PENDING_VERIFICATION means the verification worker has not answered; anything else means it answered ' +
                    'something other than a high-certainty identity contradiction.' +
                    (firstStatuses.length > 0 && !firstStatuses.includes('PENDING_VERIFICATION')
                        ? ' The very first read was already final, so a stored verdict was reused and the verifier was not asked.'
                        : ''),
            );
        }

        await timing.sleep(timing.intervalMs);
    }
}

/** Injectable pacing, so a unit test never sleeps and the integration tier can slow down. */
export interface ApplyOptions {
    readonly sleep?: (ms: number) => Promise<void>;
    readonly writeSpacingMs?: number;
}

/**
 * Keeps a burst of writes under the service's per-user limit.
 *
 * 30 writes/min is one every two seconds; 250 ms is comfortably inside the limit's own burst allowance
 * while adding well under a second to a typical reset, which touches a handful of rows.
 */
const WRITE_SPACING_MS = 250;

/**
 * Carry out the plan: deletes first, then creates.
 *
 * Order is load-bearing. A create before its delete can collide with a duplicate title the delete was about
 * to remove, and the library would briefly hold two rows a flow could match either of.
 *
 * @sideEffect Deletes and creates recipes and collections.
 */
export async function applyPlan(
    client: RecipeServiceClient,
    plan: WorldResetPlan,
    options: ApplyOptions = {},
): Promise<void> {
    const sleep = options.sleep ?? ((ms: number) => delay(ms));
    const spacing = options.writeSpacingMs ?? WRITE_SPACING_MS;

    for (const id of plan.deleteCollectionIds) {
        await client.deleteCollection(id);
        await sleep(spacing);
    }

    for (const id of plan.deleteRecipeIds) {
        await client.deleteRecipe(id);
        await sleep(spacing);
    }

    // Serial: the service lists newest first, so creation order decides which page a collection lands on.
    for (const name of plan.createCollections) {
        await client.createCollection({ name, visibility: 'private' });
        await sleep(spacing);
    }

    if (plan.create.length === 0) {
        return;
    }

    const ingredientIds = await ensureIngredients(client, plan.create);

    for (const recipe of plan.create) {
        await client.createRecipe(toCreateRequest(recipe, ingredientIds));
        await sleep(spacing);
    }
}
