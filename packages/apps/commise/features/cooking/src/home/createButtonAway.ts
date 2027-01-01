/**
 * @module createButtonAway — when Home's "New recipe" steps aside for "Continue cooking" (D4 of plan 0006-r2): on a low
 * window with an open dish, until the first scroll. A page that fits has no first scroll, so the button stays.
 *
 * @pattern Specification — one rule of four facts, which each platform measures
 */
export interface CreateButtonFacts {
    readonly dishOpen: boolean;
    readonly lowWindow: boolean;
    readonly atTop: boolean;
    readonly pageScrolls: boolean;
}

/** Whether the button is away. Pure. */
export function createButtonAway({ dishOpen, lowWindow, atTop, pageScrolls }: CreateButtonFacts): boolean {
    return dishOpen && lowWindow && atTop && pageScrolls;
}
