/**
 * The one media query hook.
 *
 * Mutation lens: ignore the query, stop following a change, remove another function than the one added, or answer the
 * server from the window, and a row fails.
 */
import { act, renderHook } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useMediaQuery } from '../useMediaQuery.js';

/** A `matchMedia` that matches one query, which a test can switch off. */
function stubMatching(query: string) {
    const listeners = new Set<() => void>();
    const state = { matches: true };

    vi.stubGlobal('matchMedia', (asked: string) => ({
        get matches() {
            return asked === query && state.matches;
        },
        addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
        removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    }));

    return { state, listeners };
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('useMediaQuery', () => {
    it('answers its own query, follows a change, and stops listening when it unmounts', () => {
        const { state, listeners } = stubMatching('(pointer: fine)');
        const { result, unmount } = renderHook(() => useMediaQuery('(pointer: fine)'));

        expect(result.current).toBe(true);
        expect(renderHook(() => useMediaQuery('(pointer: coarse)')).result.current).toBe(false);

        act(() => {
            state.matches = false;
            listeners.forEach((listener) => {
                listener();
            });
        });

        expect(result.current).toBe(false);

        const before = listeners.size;
        unmount();

        expect(listeners.size).toBe(before - 1);
    });

    it('is false where there is no matchMedia', () => {
        vi.stubGlobal('matchMedia', undefined);

        expect(renderHook(() => useMediaQuery('(pointer: fine)')).result.current).toBe(false);
    });

    it('is false on the server, whatever the window answers', () => {
        stubMatching('(pointer: fine)');
        const Probe = () => <p>{String(useMediaQuery('(pointer: fine)'))}</p>;

        expect(renderToString(<Probe />)).toBe('<p>false</p>');
    });
});
