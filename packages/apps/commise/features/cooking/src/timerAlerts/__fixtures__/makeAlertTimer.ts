import type { ActiveTimer } from '@kitchensink/cooking-core';

import type { PhoneAlert } from '../alertPhone.js';

export const ID = '01890a5d-ac96-7c0e-8000-000000000001';

type State =
    | { readonly kind: 'running'; readonly endsAt: number }
    | { readonly kind: 'paused'; readonly remainingMs: number }
    | { readonly kind: 'ringing' | 'endedAway'; readonly endedAt: number };

/** A timer of the reducer in one state. */
export function makeActiveTimer(
    state: State & Partial<Pick<ActiveTimer, 'id' | 'run' | 'label' | 'origin'>>,
): ActiveTimer {
    return {
        id: ID,
        run: 1,
        recipeId: 'recipe-1',
        stepIndex: 1,
        stepDigest: 'digest',
        ordinal: 1,
        label: undefined,
        origin: { kind: 'added' },
        durationMs: 60_000,
        // The alerts never read when a timer was paused.
        ...(state.kind === 'paused' ? { ...state, pausedAt: 0 } : state),
    };
}

/** An alert as the phone lists it. */
export function makePhoneAlert(over: Partial<PhoneAlert> = {}): PhoneAlert {
    return { id: ID, run: 1, endsAt: 60_000, title: 'Roast done', body: 'Roast chicken, step 2', ...over };
}
