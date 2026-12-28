/**
 * @module @commise/features-account/erasure — the pure, cross-platform domain logic for GDPR account
 * ERASURE (CR-002 / U4b), DISTINCT from account CLOSURE (`ProfileServiceClient.deleteMe` — recoverable).
 *
 * Erasure is IRREVERSIBLE. This module is the single authority the web and mobile erasure UIs both read, so
 * they cannot drift on (a) the exact confirmation-phrase gate or (b) which recipes the donate election may
 * offer. No React, no platform APIs — total functions over the recipe-domain type only.
 */
import { RecipeStatus, RecipeVisibility, type Recipe } from '@kitchensink/recipe-core';

/**
 * The exact phrase a user MUST type to confirm the irreversible erasure (U7). This is the CLIENT-SIDE
 * canonical copy: the recipe service owns the server-side literal
 * (`ErasureRequestDto.ACCOUNT_ERASURE_CONFIRMATION_PHRASE`) and re-validates every request, but the UI cannot
 * import a backend package across the workspace boundary — so this is the one client-side mirror both
 * platforms render and match against. The two literals are pinned equal by this package's tests and the
 * server's own contract test; changing one without the other would `400` every erasure.
 */
export const ACCOUNT_ERASURE_CONFIRMATION_PHRASE = 'ERASE MY DATA';

/**
 * Whether `input` confirms the erasure — i.e. matches {@link ACCOUNT_ERASURE_CONFIRMATION_PHRASE} after
 * trimming surrounding whitespace. Mirrors the server gate EXACTLY (`phrase.trim() === PHRASE`) so the UI
 * enables "Erase" on precisely the inputs the server will accept: trimming less would block a valid
 * confirmation, trimming more (or lower-casing) would enable one the server then rejects with a `400`.
 * Case-sensitive and inner-whitespace-sensitive, like the server. Pure.
 *
 * @param input - The raw text the user typed into the confirmation field.
 * @returns True iff the trimmed input equals the confirmation phrase.
 */
export function confirmsErasurePhrase(input: string): boolean {
    return input.trim() === ACCOUNT_ERASURE_CONFIRMATION_PHRASE;
}

/** What the erasure election reads of a recipe: its two axes, a private food on a line, and why it is Hidden. */
export type ErasureElectionRecipe = Pick<Recipe, 'visibility' | 'status' | 'holdsPrivateFood' | 'hiddenReason'>;

/** Whether `recipe` is OWNER-ONLY: publicly visible is both `public` AND `published`, so everything else is owner-only. */
function isOwnerOnly(recipe: Pick<Recipe, 'visibility' | 'status'>): boolean {
    return !(recipe.visibility === RecipeVisibility.PUBLIC && recipe.status === RecipeStatus.PUBLISHED);
}

/**
 * Whether `recipe` is eligible for the erasure DONATE election — i.e. it is currently OWNER-ONLY and would
 * therefore be REMOVED by the erasure unless the owner elects to publish (donate) it. The two axes are orthogonal (a
 * `public` `draft` is still owner-only; a `private` `published` recipe is still owner-only). Offering an
 * already-public recipe would be a lie — donating it is a server no-op and it survives regardless — so those are
 * excluded. So is a recipe that holds a private food (ADR-0029 section 6): the server deletes it whatever the owner
 * elects, so offering it would be the same lie one door over. Pure.
 *
 * @param recipe - The recipe's visibility, publication status and whether it holds a private food.
 * @returns True iff the recipe is owner-only, shareable, and removed unless donated.
 */
export function isErasureDonationEligible(recipe: ErasureElectionRecipe): boolean {
    return isOwnerOnly(recipe) && recipe.holdsPrivateFood !== true;
}

/**
 * Whether the erasure will DELETE `recipe` with no way to keep it: owner-only AND holding a private food. The dialog
 * lists these before the cook types the phrase, so the deletion is stated, never silent (private foods spec F7). Pure.
 */
export function isErasureBlockedByPrivateFood(recipe: ErasureElectionRecipe): boolean {
    return isOwnerOnly(recipe) && recipe.holdsPrivateFood === true;
}

/**
 * The subset of `recipes` the donate election may offer (see {@link isErasureDonationEligible}), order-preserved. Pure.
 *
 * @param recipes - The owner's recipes.
 * @returns The donation-eligible recipes, in input order.
 */
export function selectDonatableRecipes<T extends ErasureElectionRecipe>(recipes: readonly T[]): readonly T[] {
    return recipes.filter(isErasureDonationEligible);
}

/**
 * The subset of `recipes` the erasure deletes because they hold a private food (see
 * {@link isErasureBlockedByPrivateFood}), order-preserved. Pure.
 */
export function selectBlockedRecipes<T extends ErasureElectionRecipe>(recipes: readonly T[]): readonly T[] {
    return recipes.filter(isErasureBlockedByPrivateFood);
}

/** Why the erasure deletes a recipe whatever the owner ticks, in the order the dialog lists the groups. */
const DELETED_REASONS = ['hidden', 'privateFood'] as const;

/** One of {@link DELETED_REASONS}. */
export type ErasureDeletedReason = (typeof DELETED_REASONS)[number];

/** What becomes of one of the owner's recipes when the account is erased. */
export type ErasurePlace =
    | { readonly kind: 'stays' }
    | { readonly kind: 'offered' }
    | { readonly kind: 'deleted'; readonly reason: ErasureDeletedReason };

/**
 * The one place of `recipe`. The order is the rule: a Hidden recipe (any reason, also one this app does not know) is
 * deleted even when it is public and published or still a draft. Pure.
 */
export function erasurePlaceOf(recipe: ErasureElectionRecipe): ErasurePlace {
    if (recipe.hiddenReason !== undefined) {
        return { kind: 'deleted', reason: 'hidden' };
    }

    if (recipe.visibility === RecipeVisibility.PUBLIC && recipe.status === RecipeStatus.PUBLISHED) {
        return { kind: 'stays' };
    }

    return recipe.holdsPrivateFood === true ? { kind: 'deleted', reason: 'privateFood' } : { kind: 'offered' };
}

/** The recipes the dialog offers to keep, and the ones it lists as deleted. */
export interface ErasureLists<T> {
    readonly offered: readonly T[];
    /** One group for each reason that has a recipe. */
    readonly deleted: readonly { readonly reason: ErasureDeletedReason; readonly recipes: readonly T[] }[];
}

/** Each recipe in exactly one list, or in none because it stays. Order-preserving. Pure. */
export function erasureListsOf<T extends ErasureElectionRecipe>(recipes: readonly T[]): ErasureLists<T> {
    const placed = recipes.map((recipe) => ({ recipe, place: erasurePlaceOf(recipe) }));

    return {
        offered: placed.filter(({ place }) => place.kind === 'offered').map(({ recipe }) => recipe),
        deleted: DELETED_REASONS.map((reason) => ({
            reason,
            recipes: placed
                .filter(({ place }) => place.kind === 'deleted' && place.reason === reason)
                .map(({ recipe }) => recipe),
        })).filter((group) => group.recipes.length > 0),
    };
}
