/**
 * @module @commise/ui/button — a native Button size's visual height on this platform: `md` IS the touch floor, so it
 * grows with it on Android. One place, so what draws a Button and what measures one read the same number.
 */
import { touchFloor } from '../layout/touchFloor.native.js';
import { BUTTON_VISUAL_HEIGHT, type ButtonSize } from './props.js';
import { snugButtonHeight } from './snugSize.js';

/**
 * A size's visual height on this platform. Pure apart from the platform read in {@link touchFloor}.
 *
 * @param size - The Button size.
 * @param scale - The system text scale, which only the snug sizes grow with.
 * @returns The height in points.
 * @sideEffect Reads the platform.
 */
export function visualHeightOf(size: ButtonSize, scale = 1): number {
    switch (size) {
        case 'md':
            return touchFloor();
        case 'lg':
            return BUTTON_VISUAL_HEIGHT.lg;
        case 'sm':
            return BUTTON_VISUAL_HEIGHT.sm;
        case 'lgSnug':
        case 'mdSnug':
            return snugButtonHeight(scale, size);
    }
}
