// @vitest-environment jsdom
/**
 * Whether the page has moved (003A-DATASOURCES2): an observer on a sentinel at the top of the page, and no scroll
 * listener.
 */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { usePageScrolled } from '../usePageScrolled';

/** Stands in for the browser's observer: the test says whether the sentinel is in view. */
class StandInObserver {
    static readonly all: StandInObserver[] = [];
    disconnected = false;

    constructor(private readonly callback: (entries: { isIntersecting: boolean }[]) => void) {
        StandInObserver.all.push(this);
    }

    observe(): void {}

    disconnect(): void {
        this.disconnected = true;
    }

    report(isIntersecting: boolean): void {
        this.callback([{ isIntersecting }]);
    }
}

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    StandInObserver.all.length = 0;
});

describe('usePageScrolled', () => {
    it('is true while the sentinel is out of view, and adds no scroll listener', () => {
        vi.stubGlobal('IntersectionObserver', StandInObserver);
        const listen = vi.spyOn(window, 'addEventListener');
        const sentinel = document.createElement('div');
        const { result, unmount } = renderHook(() => usePageScrolled({ current: sentinel }));

        expect(result.current).toBe(false);
        act(() => {
            StandInObserver.all.at(-1)?.report(false);
        });
        expect(result.current).toBe(true);
        act(() => {
            StandInObserver.all.at(-1)?.report(true);
        });
        expect(result.current).toBe(false);
        expect(listen.mock.calls.filter(([type]) => type === 'scroll')).toEqual([]);

        unmount();
        expect(StandInObserver.all.at(-1)?.disconnected).toBe(true);
    });
});
