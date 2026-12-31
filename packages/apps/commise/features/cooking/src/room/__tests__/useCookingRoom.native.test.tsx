/**
 * The native room: the window less the safe areas, and the text scale the design system draws at.
 *
 * Mutation lens: forget a safe area, subtract a side from the height, read the window's own font scale, or drop the
 * 200% stop, and a row fails.
 */
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useCookingRoom } from '../useCookingRoom.native.js';

vi.mock('react-native', async (importOriginal) => ({
    ...(await importOriginal<typeof import('react-native')>()),
    useWindowDimensions: () => ({ width: 844, height: 390, scale: 3, fontScale: 3.1 }),
}));
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 10, right: 40, bottom: 20, left: 50 }),
}));
const text = vi.hoisted(() => ({ scale: 1.5 }));
vi.mock('@commise/ui/text', () => ({ useTextScale: () => text.scale }));

describe('useCookingRoom (native)', () => {
    it.each([
        [1.5, 1.5],
        [3.1, 2],
    ])('gives the window less each safe area, and a %s text scale as %s', (drawn, scale) => {
        text.scale = drawn;

        expect(renderHook(() => useCookingRoom()).result.current).toEqual({ width: 754, height: 360, scale });
    });

    it('keeps the same object until a value changes', () => {
        const { result, rerender } = renderHook(() => useCookingRoom());
        const first = result.current;

        rerender();

        expect(result.current).toBe(first);
    });
});
