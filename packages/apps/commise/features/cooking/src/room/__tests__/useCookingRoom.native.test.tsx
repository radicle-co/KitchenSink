/**
 * The native room: the window less the safe areas, and the text scale the design system draws at, with no cap.
 *
 * Mutation lens: forget a safe area, subtract a side from the height, or cap the scale, and a row fails.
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
vi.mock('@commise/ui/text', () => ({ useTextScale: () => 3.1 }));

describe('useCookingRoom (native)', () => {
    it('gives the window less each safe area, at the uncapped text scale', () => {
        expect(renderHook(() => useCookingRoom()).result.current).toEqual({ width: 754, height: 360, scale: 3.1 });
    });

    it('keeps the same object until a value changes', () => {
        const { result, rerender } = renderHook(() => useCookingRoom());
        const first = result.current;

        rerender();

        expect(result.current).toBe(first);
    });
});
