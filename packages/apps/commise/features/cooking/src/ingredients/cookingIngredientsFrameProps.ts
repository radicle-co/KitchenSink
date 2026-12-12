/**
 * @module cookingIngredientsFrameProps — the props of the two frames around the one cooking ingredients list, on web
 * and native. The sheet serves L1 and L1w and the column serves L2 and L3. Native picks one by band, and web mounts
 * both and lets CSS pick, so there is no mode prop. Each frame draws the title once (the list draws none) and neither
 * draws a Done: the sheet's × is the one close (designer's D73).
 */
import type { CookingMessages } from '../messages.js';

import type { CookingIngredientsListProps } from './cookingIngredientsListProps.js';

/** The pinned column, always open at L2 and L3: the list's props, with no close. */
export type CookingIngredientsColumnProps = CookingIngredientsListProps;

/** The bottom sheet at L1 and L1w. */
export interface CookingIngredientsSheetProps extends Omit<CookingIngredientsListProps, 'copy'> {
    /** The Clear ticks label, and the accessible name of the sheet's × close. */
    readonly copy: Pick<CookingMessages['ingredients'], 'clear' | 'close'>;
    /** Whether the sheet is on screen. The screen owns it, and every close route reports through `onClose`. */
    readonly open: boolean;
    /**
     * The host has set the sheet aside while another window (the alarm) is up; `open` stays true. Native only: React Native
     * shows one window at a time on iOS, so a second Modal never appears over the sheet's (`Sheet`'s `held`).
     */
    readonly held?: boolean;
    /** Every close route calls this: ×, swipe down, the scrim, Escape on web, Back on Android. */
    readonly onClose: () => void;
}
