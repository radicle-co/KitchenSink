/**
 * Where the focus goes as the cook moves.
 *
 * Mutation lens: ask on opening, ask for the step on Done, or ask again without a move, and a row fails.
 */
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { COOKING_DONE_TITLE_FOCUS_ID, COOKING_STEP_FOCUS_ID } from '../cookingFocusIds.js';
import { useCookingFocus } from '../useCookingFocus.js';

describe('useCookingFocus', () => {
    it('asks for the new step after a move, for the title on Done, and for nothing on opening', () => {
        const { result, rerender } = renderHook((place) => useCookingFocus(place), {
            initialProps: { finished: false, moves: 0 },
        });
        const request = vi.spyOn(result.current, 'request');
        const first = result.current;

        rerender({ finished: false, moves: 0 });
        expect(request).not.toHaveBeenCalled();
        rerender({ finished: false, moves: 1 });
        expect(request).toHaveBeenLastCalledWith(COOKING_STEP_FOCUS_ID);
        rerender({ finished: true, moves: 1 });
        expect(request).toHaveBeenLastCalledWith(COOKING_DONE_TITLE_FOCUS_ID);
        rerender({ finished: true, moves: 1 });
        expect(request).toHaveBeenCalledTimes(2);
        expect(result.current).toBe(first);
    });
});
