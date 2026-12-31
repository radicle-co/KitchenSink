/**
 * @module room/useCookingRoom (native) — the window less its safe areas, and the text scale the design system draws at.
 *
 * @pattern Adapter — the window, the safe areas and the text scale in, a room out
 */
import { FONT_SCALE_CAP } from '@commise/ui/font-scale-cap';
import { useTextScale } from '@commise/ui/text';
import { useMemo } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { CookingRoom } from './cookingRoom.js';

/** @returns The room the cooking page has, the same object until a value changes. */
export function useCookingRoom(): CookingRoom {
    const window = useWindowDimensions();
    const { top, right, bottom, left } = useSafeAreaInsets();
    // The size the text is drawn at: a phone stops growing it here.
    const scale = Math.min(useTextScale(), FONT_SCALE_CAP);
    const width = window.width - left - right;
    const height = window.height - top - bottom;

    return useMemo(() => ({ width, height, scale }), [width, height, scale]);
}
