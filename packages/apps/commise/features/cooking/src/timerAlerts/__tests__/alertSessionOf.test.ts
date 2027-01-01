import { describe, expect, it } from 'vitest';

import { cookingMessages } from '../../messages.js';
import { createTimerStore } from '../../timer/timerStore.js';
import { alertSessionOf } from '../alertSessionOf.js';

const sessionOf = (store: ReturnType<typeof createTimerStore>) =>
    alertSessionOf(
        store,
        () => undefined,
        () => cookingMessages.en,
    );

describe('alertSessionOf', () => {
    it('has no name for a timer that the store does not hold, also when the store is empty', () => {
        expect(sessionOf(createTimerStore()).labelOf('gone')).toBeUndefined();
    });

    it('names the timer that was asked for, and no other', () => {
        const store = createTimerStore();
        const id = store.start({
            recipeId: 'rec_1',
            stepIndex: 0,
            stepDigest: 's1:0000000b',
            label: { kind: 'typed', text: 'Rice' },
            origin: { kind: 'added' },
            durationMs: 60_000,
        });
        const session = sessionOf(store);

        expect(session.labelOf(id ?? '')).toEqual({ kind: 'typed', text: 'Rice' });
        expect(session.labelOf('gone')).toBeUndefined();
    });
});
