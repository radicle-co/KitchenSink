/**
 * @module home/resumeCookingRoutes — where the open dishes' ways out go, provided by the Home surface to their host.
 *
 * @pattern Context-injected dependency — a stable component reads what the composition root provides
 */
import { createContext } from 'react';

export interface ResumeCookingRoutes {
    readonly onOpenRecipe: (recipeId: string) => void;
    readonly onContinue: (recipeId: string) => void;
    /** Where the screen reader goes when the last card is gone. */
    readonly focusAfterSection: () => void;
}

/** `null` outside a Home surface: a silent default would leave the cards' buttons doing nothing. */
export const ResumeCookingRoutesContext = createContext<ResumeCookingRoutes | null>(null);
