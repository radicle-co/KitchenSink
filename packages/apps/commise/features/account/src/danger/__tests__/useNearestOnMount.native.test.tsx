/**
 * An element shows itself once when it mounts, if it is hidden (a refused erase's error line, which the cook must see
 * without a scroll): it sends the reveal host one `nearest` request on mount and releases it on unmount. A re-render
 * sends nothing more, so a footer that moves around it does not scroll the dialog a second time.
 */
import { renderHook } from '@testing-library/react';
import type { FC, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { FieldRevealContext, type FieldRevealer, type RevealTarget } from '@commise/ui/field-reveal';

import { useNearestOnMount } from '../useNearestOnMount.native.js';

/** A host whose revealer is a spy, and the release it hands back. */
function hosted() {
    const release = vi.fn();
    const revealer = vi.fn<FieldRevealer>(() => release);
    const wrapper: FC<{ readonly children: ReactNode }> = ({ children }) => (
        <FieldRevealContext.Provider value={revealer}>{children}</FieldRevealContext.Provider>
    );

    return { release, revealer, wrapper };
}

const node: RevealTarget = { measureLayout: () => undefined };

describe('useNearestOnMount', () => {
    it('sends one nearest request carrying the element’s node when it mounts', () => {
        const { revealer, wrapper } = hosted();

        renderHook(() => useNearestOnMount({ current: node }), { wrapper });

        expect(revealer).toHaveBeenCalledExactlyOnceWith({ kind: 'nearest', field: node });
    });

    it('asks once, however often the element re-renders', () => {
        const { revealer, wrapper } = hosted();
        const { rerender } = renderHook(() => useNearestOnMount({ current: node }), { wrapper });

        rerender();
        rerender();

        expect(revealer).toHaveBeenCalledTimes(1);
    });

    it('sends nothing when the element has no node yet', () => {
        const { revealer, wrapper } = hosted();

        renderHook(() => useNearestOnMount({ current: null }), { wrapper });

        expect(revealer).not.toHaveBeenCalled();
    });

    it('releases the request when the element unmounts', () => {
        const { release, revealer, wrapper } = hosted();
        const { unmount } = renderHook(() => useNearestOnMount({ current: node }), { wrapper });

        expect(release).not.toHaveBeenCalled();

        unmount();

        expect(revealer).toHaveBeenCalledTimes(1);
        expect(release).toHaveBeenCalledTimes(1);
    });
});
