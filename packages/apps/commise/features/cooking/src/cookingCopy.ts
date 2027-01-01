import { fillTemplate } from '@commise/i18n';
import type { StepPlace } from '@kitchensink/cooking-core';

import type { CookingAction } from './cookingViewProps.js';
import type { CookingHeadingProps } from './page/headingProps.js';
import type { CookingMessages, CookingNavMessages } from './messages.js';

/** One of the two controls of the pair at the foot of a step. */
export interface CookingNavControl {
    readonly label: string;
    /** The accessible name: it names the step the control goes to. */
    readonly a11yName: string;
}

/** The forward control: which action it is. */
export interface CookingForwardControl extends CookingNavControl {
    readonly kind: 'next' | 'finish';
}

/** The Back and Next pair for one step. */
export interface CookingNav {
    readonly back: CookingNavControl;
    readonly forward: CookingForwardControl;
}

/** What the pair is decided from. */
export interface NavInput {
    /** Where the cook is, with the neighbours Back and Next lead to: the session hook's `place`. */
    readonly place: StepPlace;
    /** The navigation copy. */
    readonly copy: CookingNavMessages;
}

/**
 * The Back and Next pair for a step: Back always says "Back", and names the recipe on step 1 or the step it goes to.
 * Forward is Next step, and Finish on the last step. Ticks change neither (R48).
 *
 * @param input - The place and the copy.
 * @returns The two controls. Pure.
 */
export function navOf({ place, copy }: NavInput): CookingNav {
    const back: CookingNavControl = {
        label: copy.back,
        a11yName: place.previous === null ? copy.backA11yRecipe : fillTemplate(copy.backA11y, { n: place.previous }),
    };
    const forward: CookingForwardControl =
        place.next === null
            ? { kind: 'finish', label: copy.finish, a11yName: copy.finish }
            : { kind: 'next', label: copy.next, a11yName: fillTemplate(copy.nextA11y, { n: place.next }) };

    return { back, forward };
}

/**
 * Exit, the same control on every screen that has a top bar.
 *
 * @param top - The top bar copy.
 * @param onLeave - Where Exit goes: the recipe page.
 * @returns The Exit action. Pure.
 */
export function exitOf(top: CookingMessages['top'], onLeave: () => void): CookingHeadingProps['exit'] {
    return { label: top.exit, name: top.exitA11y, onPress: onLeave };
}

/**
 * The accessible-name prop of a Button, only when the action has a fuller name than its label: an optional prop is
 * never passed as `undefined`.
 *
 * @param action - The action a Button draws.
 * @returns `{ accessibilityLabel }` or an empty object. Pure.
 */
export function nameOf(action: CookingAction): { accessibilityLabel?: string } {
    return action.accessibilityLabel === undefined ? {} : { accessibilityLabel: action.accessibilityLabel };
}
