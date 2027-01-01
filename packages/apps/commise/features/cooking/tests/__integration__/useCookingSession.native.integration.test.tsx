import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { makeKeptSession } from '../../src/__fixtures__/makeKeptSession.js';
import { settle } from '../../src/__fixtures__/settleKept.js';
import { useCookingSession } from '../../src/useCookingSession.js';

afterEach(cleanup);

/**
 * The same hook on the native lane, over cooking-core's real reducers: the walk is shared with web.
 */
const STEPS = [
    { stepNumber: 1, instruction: 'Heat the oil. Add the onion.' },
    { stepNumber: 2, instruction: 'Stir until golden.' },
];

const mount = async () => {
    const { wrapper } = await makeKeptSession();
    const view = renderHook(() => useCookingSession({ recipeId: 'rec_1', steps: STEPS }), { wrapper });
    await settle();

    return view;
};

describe('useCookingSession on the native lane', () => {
    it('walks the steps and ticks lines as on web', async () => {
        const { result } = await mount();

        await settle(() => {
            result.current.toggleLine(0);
        });
        expect(result.current.focusLine).toBe(1);

        await settle(() => {
            result.current.next();
        });
        expect(result.current.place).toEqual({ position: 2, total: 2, previous: 1, next: null });

        await settle(() => {
            result.current.next();
        });
        expect(result.current.status).toBe('complete');
    });
});
