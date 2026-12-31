/**
 * The web room: the window and the root text size, the same object until a value changes, and the smallest room on the
 * server.
 *
 * Mutation lens: return a fresh object on each read, ignore the root font size or a resize, cap the scale, or give the
 * server the real window, and a row fails.
 */
import { act, renderHook } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useCookingRoom } from '../useCookingRoom.js';

/** Sizes jsdom's window, then tells the page, as a browser does. */
function resizeTo(width: number, height: number, rootPx = ''): void {
    vi.stubGlobal('innerWidth', width);
    vi.stubGlobal('innerHeight', height);
    document.documentElement.style.fontSize = rootPx;
    act(() => {
        window.dispatchEvent(new Event('resize'));
    });
}

afterEach(() => {
    vi.unstubAllGlobals();
    document.documentElement.style.fontSize = '';
});

describe('useCookingRoom', () => {
    it('reads the window, and the default text size as 1', () => {
        resizeTo(390, 844);

        expect(renderHook(() => useCookingRoom()).result.current).toEqual({ width: 390, height: 844, scale: 1 });
    });

    it('reads the root text size at a resize, with no cap', () => {
        resizeTo(390, 844);
        const { result } = renderHook(() => useCookingRoom());

        resizeTo(844, 390, '48px');

        expect(result.current).toEqual({ width: 844, height: 390, scale: 3 });
    });

    it('keeps the same object until a value changes', () => {
        resizeTo(390, 844);
        const { result, rerender } = renderHook(() => useCookingRoom());
        const first = result.current;

        rerender();
        resizeTo(390, 844);

        expect(result.current).toBe(first);
    });

    it.each([
        ['width', 391, 844, ''],
        ['height', 390, 845, ''],
        ['text size', 390, 844, '20px'],
    ])('reads a resize that changes the %s alone', (_changed, width, height, rootPx) => {
        resizeTo(390, 844);
        const { result } = renderHook(() => useCookingRoom());
        const first = result.current;

        resizeTo(width, height, rootPx);

        expect(result.current).not.toEqual(first);
    });

    it('reads 1 from an engine that computes no text size', () => {
        vi.spyOn(window, 'getComputedStyle').mockReturnValue({ fontSize: '' } as CSSStyleDeclaration);
        resizeTo(500, 700);

        expect(renderHook(() => useCookingRoom()).result.current).toEqual({ width: 500, height: 700, scale: 1 });
        vi.mocked(window.getComputedStyle).mockRestore();
    });

    it('draws the smallest room on the server, whatever the window', () => {
        resizeTo(1280, 800);
        const Probe = () => <p>{JSON.stringify(useCookingRoom())}</p>;

        expect(renderToString(<Probe />).replaceAll('&quot;', '"')).toContain('{"width":320,"height":568,"scale":2}');
    });

    it('stops listening when it unmounts', () => {
        resizeTo(390, 844);
        const added = vi.spyOn(window, 'addEventListener');
        const removed = vi.spyOn(window, 'removeEventListener');

        renderHook(() => useCookingRoom()).unmount();

        const listener = added.mock.calls.find(([type]) => type === 'resize')?.[1];

        expect(removed).toHaveBeenCalledWith('resize', listener);
        added.mockRestore();
        removed.mockRestore();
    });
});
