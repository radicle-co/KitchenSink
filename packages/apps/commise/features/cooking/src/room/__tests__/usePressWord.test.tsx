/**
 * Which word a cook's press takes: "click" for a mouse, "tap" for a finger and on the server.
 *
 * Mutation lens: swap the two words, ask another media query, or give the server the mouse word, and a row fails.
 */
import { act, renderHook } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { usePressWord } from '../usePressWord.js';

/** A `matchMedia` whose pointer a test can change, as plugging in a mouse does. */
function stubPointer(fine: boolean) {
    let isFine = fine;
    const listeners = new Set<() => void>();

    vi.stubGlobal('matchMedia', (query: string) => ({
        get matches() {
            return query === '(pointer: fine)' && isFine;
        },
        addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
        removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    }));

    return {
        change: (next: boolean) => {
            isFine = next;
            listeners.forEach((listener) => {
                listener();
            });
        },
        listenerCount: () => listeners.size,
    };
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('usePressWord', () => {
    it('says click for a fine pointer and tap without one, following a change', () => {
        const pointer = stubPointer(true);
        const { result } = renderHook(() => usePressWord());

        expect(result.current).toBe('click');
        act(() => {
            pointer.change(false);
        });
        expect(result.current).toBe('tap');
    });

    it('stops listening when it unmounts', () => {
        const pointer = stubPointer(false);

        renderHook(() => usePressWord()).unmount();

        expect(pointer.listenerCount()).toBe(0);
    });

    it('says tap on the server even where the pointer is fine', () => {
        stubPointer(true);
        const Probe = () => <p>{usePressWord()}</p>;

        expect(renderToString(<Probe />)).toContain('tap');
    });

    it('says tap where there is no matchMedia', () => {
        vi.stubGlobal('matchMedia', undefined);

        expect(renderHook(() => usePressWord()).result.current).toBe('tap');
    });
});
