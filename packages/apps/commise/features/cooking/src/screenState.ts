/** Where the read of the recipe stands. `gone` is a recipe that can no longer be read (removed, or no longer visible). */
export type CookingRead = 'pending' | 'failed' | 'gone' | 'ready';

/** What the screen decides from before a session exists. All of it is data the host already holds. */
export interface CookingReadInput {
    /** The recipe read. */
    readonly read: CookingRead;
    /** Whether the device is offline. It only changes the words of the load error. */
    readonly offline: boolean;
    /**
     * How many steps the recipe has WITH TEXT, from cooking-core's `countCookableSteps`. A raw step count
     * would disagree with the Start cooking gate and the place.
     */
    readonly stepCount: number;
}

/** The screen before a session exists. `ready` hands over to the session. */
export type CookingReadState =
    | { readonly kind: 'loading' }
    | { readonly kind: 'error'; readonly offline: boolean }
    | { readonly kind: 'gone' }
    | { readonly kind: 'noSteps' }
    | { readonly kind: 'ready' };

/**
 * Decide the screen before a session exists. The order is the precedence: the read first, then an empty recipe. A
 * redirect (a draft's link) is navigation, not a screen state.
 *
 * @pattern Visitor — one discriminated union, decided once, so each shell switches over it exhaustively
 * @param input - The read and the step count.
 * @returns The screen. Pure.
 */
export function cookingReadStateOf(input: CookingReadInput): CookingReadState {
    switch (input.read) {
        case 'pending':
            return { kind: 'loading' };
        case 'failed':
            return { kind: 'error', offline: input.offline };
        case 'gone':
            return { kind: 'gone' };
        case 'ready':
            return input.stepCount === 0 ? { kind: 'noSteps' } : { kind: 'ready' };
    }
}
