/**
 * @module cookingViewProps — the props of cooking mode: the screen's props (what the route adapter hands
 * `CookingScreen`), Done's words and the loading body. The ingredients list's props live in
 * `ingredients/cookingIngredientsListProps.ts`. Every string here is already localised and filled by the screen: a
 * render component never formats copy.
 */
import type { CookLinkInput } from '@kitchensink/cooking-core';
import type { RecipeIngredientView, RecipeStepView } from '@kitchensink/recipe-core';

import type { LoadingPhase } from './loadingPhase.js';
import type { UseCookingSessionInput } from './useCookingSession.js';

/** The recipe as the screen cooks it: what the session reads, the title Done names, and the status the link reads. */
export interface CookingRecipe {
    readonly id: string;
    readonly title: string;
    readonly status: CookLinkInput['status'];
    readonly steps: readonly (UseCookingSessionInput['steps'][number] & Pick<RecipeStepView, 'timerSeconds'>)[];
    /** The recipe's ingredient lines in stored order. Empty, never absent: "no ingredients" is a held fact. */
    readonly ingredients: readonly RecipeIngredientView[];
    /** The servings the recipe was authored with, the base of the cook's scaling. */
    readonly servings: number;
}

/**
 * Where the read of the recipe stands, as the route adapter knows it. `ready` needs the viewer KNOWN: until it is, the
 * adapter reports `pending`, so no cook-link decision is ever taken on a guess.
 */
export type CookingScreenRead =
    | { readonly kind: 'pending'; readonly retry: () => void }
    | { readonly kind: 'failed'; readonly offline: boolean; readonly retry: () => void }
    | { readonly kind: 'gone' }
    | { readonly kind: 'ready'; readonly recipe: CookingRecipe; readonly viewerIsOwner: boolean };

/** Where each way out of cooking mode goes. */
export interface CookingWays {
    /** Exit, Back on step 1, and Back to the recipe: to the recipe page, by route, never by history. */
    readonly onLeave: () => void;
    /** To the editor, replacing the cook route: the owner's Edit recipe on a recipe with no steps, and where an owner's draft link goes. */
    readonly onEdit: () => void;
    /** Go to Home from a recipe that is gone. */
    readonly onHome: () => void;
}

/** Props for `CookingScreen`, on both platforms. */
export interface CookingScreenProps extends CookingWays {
    readonly read: CookingScreenRead;
    /**
     * The recipe id of the route, known before the read settles. The exit message names only this recipe's timer, also
     * while the recipe loads.
     */
    readonly recipeId: string;
}

/** A control the cook presses: its visible label, an optional fuller accessible name, and what it does. */
export interface CookingAction {
    /** The visible label. */
    readonly label: string;
    /** The accessible name, when it says more than the label. It always contains the label (WCAG 2.5.3). */
    readonly accessibilityLabel?: string;
    readonly onPress: () => void;
}

/** Done's words. Its actions are pinned in the foot, like Back and Next. */
export interface CookingDoneProps {
    /** "All 6 steps done": the page's h1. */
    readonly title: string;
    /** "{recipe}. Enjoy it." */
    readonly enjoy: string;
    /**
     * The line about the screen, only where it was kept on: "The screen can turn off again.", or "The screen stays on
     * until your {label} timer ends." while a timer holds it on ("last timer" for two or more).
     */
    readonly screenNote?: string;
}

/** What the loading body shows: nothing at first, then the skeleton, then its label too. `slow` is the slow-load notice. */
type CookingLoadingPhase = Exclude<LoadingPhase, 'slow'>;

/** Props for `CookingLoading`. */
export interface CookingLoadingProps {
    /** How long the recipe has been loading, as what the body draws. */
    readonly phase: CookingLoadingPhase;
    /** "Opening the recipe…" */
    readonly label: string;
}
