/**
 * @module @commise/features-account/erasure — the pure, cross-platform domain logic for GDPR account
 * ERASURE (CR-002 / U4b), DISTINCT from account CLOSURE (`ProfileServiceClient.deleteMe` — recoverable).
 *
 * Erasure is IRREVERSIBLE. This module is the single authority the web and mobile erasure UIs both read, so
 * they cannot drift on (a) the exact confirmation-phrase gate or (b) which recipes the donate election may
 * offer. No React, no platform APIs — total functions over the recipe-domain type only.
 */
import { RecipeStatus, RecipeVisibility, type Recipe } from '@kitchensink/recipe-core';
import type { NotKeepableReason } from '@kitchensink/recipe-core/recipe-state';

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

/** What the erasure election reads of a recipe. */
export type ErasureElectionRecipe = Pick<
    Recipe,
    'visibility' | 'status' | 'holdsPrivateFood' | 'hiddenReason' | 'notKeepableReason'
>;

/** Why the erasure deletes a recipe whatever the owner ticks, in the order the dialog lists the groups. */
const DELETED_REASONS = ['unsaidFixable', 'unsaid', 'source', 'fromPerson', 'hidden', 'privateFood', 'other'] as const;

/** One of {@link DELETED_REASONS}. */
export type ErasureDeletedReason = (typeof DELETED_REASONS)[number];

/** What becomes of one of the owner's recipes when the account is erased. */
type ErasurePlace =
    | { readonly kind: 'stays' }
    | { readonly kind: 'offered' }
    | { readonly kind: 'deleted'; readonly reason: ErasureDeletedReason };

/** The group of each word the service can send today. A new word does not compile until it has a group here. */
const GROUP_OF_WORD = {
    fromPerson: 'fromPerson',
    tooClose: 'other',
    source: 'source',
    privateFood: 'privateFood',
    statementMissing: 'unsaid',
} as const satisfies Record<NotKeepableReason, ErasureDeletedReason>;

/** Whether this app knows the word. The wire type is an open string. Pure. */
function isKnownWord(word: string): word is NotKeepableReason {
    return Object.hasOwn(GROUP_OF_WORD, word);
}

/**
 * The group of the service's word. A word this app does not know still lists the recipe. Only a private, published
 * recipe can still be kept by saying where it is from. Pure.
 */
function reasonOfWord(word: string, recipe: ErasureElectionRecipe): ErasureDeletedReason {
    if (!isKnownWord(word)) {
        return 'other';
    }

    const fixable = recipe.visibility === RecipeVisibility.PRIVATE && recipe.status === RecipeStatus.PUBLISHED;

    return word === 'statementMissing' && fixable ? 'unsaidFixable' : GROUP_OF_WORD[word];
}

/**
 * The one place of `recipe`. The order is the rule: a Hidden recipe (any reason, also one this app does not know) is
 * deleted even when it is public and published or still a draft; then the service's word wins over what this app can
 * work out. A service that sends no word leaves the private-food flag. Pure.
 */
export function erasurePlaceOf(recipe: ErasureElectionRecipe): ErasurePlace {
    if (recipe.hiddenReason !== undefined) {
        return { kind: 'deleted', reason: 'hidden' };
    }

    if (recipe.notKeepableReason !== undefined) {
        return { kind: 'deleted', reason: reasonOfWord(recipe.notKeepableReason, recipe) };
    }

    if (recipe.visibility === RecipeVisibility.PUBLIC && recipe.status === RecipeStatus.PUBLISHED) {
        return { kind: 'stays' };
    }

    return recipe.holdsPrivateFood === true ? { kind: 'deleted', reason: 'privateFood' } : { kind: 'offered' };
}

/** One reason's recipes. */
interface ErasureGroup<T> {
    readonly reason: ErasureDeletedReason;
    readonly recipes: readonly T[];
}

/** The recipes the dialog offers to keep, and the ones it lists as deleted. */
export interface ErasureLists<T> {
    readonly offered: readonly T[];
    /** One group for each reason that has a recipe. */
    readonly deleted: readonly ErasureGroup<T>[];
    /** There, and `true`, when nothing is offered and a private recipe or a draft is among the deleted ones. */
    readonly noneKeepable?: true;
}

/** Each recipe in exactly one list, or in none because it stays. Order-preserving. Pure. */
export function erasureListsOf<T extends ErasureElectionRecipe>(recipes: readonly T[]): ErasureLists<T> {
    const placed = recipes.map((recipe) => ({ recipe, place: erasurePlaceOf(recipe) }));
    const offered = placed.filter(({ place }) => place.kind === 'offered').map(({ recipe }) => recipe);
    const noneKeepable =
        offered.length === 0 &&
        placed.some(
            ({ recipe, place }) =>
                place.kind === 'deleted' &&
                (recipe.visibility === RecipeVisibility.PRIVATE || recipe.status === RecipeStatus.DRAFT),
        );

    return {
        offered,
        deleted: DELETED_REASONS.map((reason) => ({
            reason,
            recipes: placed
                .filter(({ place }) => place.kind === 'deleted' && place.reason === reason)
                .map(({ recipe }) => recipe),
        })).filter((group) => group.recipes.length > 0),
        ...(noneKeepable ? { noneKeepable } : {}),
    };
}

/**
 * The groups as the dialog shows them. Once the choice is locked, the cook can no longer follow the advice to open a
 * recipe and keep it, so those recipes stand with the ones that only say what is missing. Pure.
 */
export function erasureGroupsShown<T>(groups: readonly ErasureGroup<T>[], locked: boolean): readonly ErasureGroup<T>[] {
    const fixable = groups.find((group) => group.reason === 'unsaidFixable');

    if (!locked || fixable === undefined) {
        return groups;
    }

    const unsaid = groups.find((group) => group.reason === 'unsaid');

    return [
        { reason: 'unsaid', recipes: [...fixable.recipes, ...(unsaid?.recipes ?? [])] },
        ...groups.filter((group) => group !== fixable && group !== unsaid),
    ];
}
