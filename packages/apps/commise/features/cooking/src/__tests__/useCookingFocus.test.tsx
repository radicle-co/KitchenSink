/**
 * Where the focus goes as the cook moves.
 *
 * Mutation lens: ask on opening, ask for the step on Done, ask again without a move, or take the focus from the Undo
 * that held it, and a row fails.
 */
import { createFocusRequestStore } from '@commise/ui/focus-request';
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { COOKING_DONE_TITLE_FOCUS_ID, COOKING_STEP_FOCUS_ID } from '../cookingFocusIds.js';
import { useCookingFocus, type CookingFocusPlace } from '../useCookingFocus.js';

const mount = (initialProps: CookingFocusPlace) => {
    const store = createFocusRequestStore();
    const request = vi.spyOn(store, 'request');
    const { rerender } = renderHook((place: CookingFocusPlace) => useCookingFocus(store, place), { initialProps });

    return { request, rerender };
};

describe('useCookingFocus', () => {
    it('asks for the new step after a move, for the title on Done, and for nothing on opening', () => {
        const { request, rerender } = mount({ finished: false, moves: 0 });

        rerender({ finished: false, moves: 0 });
        expect(request).not.toHaveBeenCalled();
        rerender({ finished: false, moves: 1 });
        expect(request).toHaveBeenLastCalledWith(COOKING_STEP_FOCUS_ID);
        rerender({ finished: true, moves: 2 });
        expect(request).toHaveBeenLastCalledWith(COOKING_DONE_TITLE_FOCUS_ID);
        rerender({ finished: true, moves: 2 });
        expect(request).toHaveBeenCalledTimes(2);
    });

    it('asks for the title when the session opens on Done', () => {
        expect(mount({ finished: true, moves: 0 }).request).toHaveBeenCalledWith(COOKING_DONE_TITLE_FOCUS_ID);
    });

    it('leaves the focus where it is when Done arrives under an Undo that holds it (AE45)', () => {
        const { request, rerender } = mount({ finished: false, moves: 0 });

        rerender({ finished: true, moves: 1, keepFocus: true });
        // The Undo is pressed later: nothing moved, so nothing is asked.
        rerender({ finished: true, moves: 1, keepFocus: false });

        expect(request).not.toHaveBeenCalled();
    });
});
