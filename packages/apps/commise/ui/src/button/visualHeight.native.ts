/**
 * @module @commise/ui/button — a native Button size's visual height on this platform: `md` IS the touch floor, so it
 * grows with it on Android. One place, so what draws a Button and what measures one read the same number.
 */
import { touchFloor } from '../layout/touchFloor.native.js';
import { BUTTON_VISUAL_HEIGHT, type ButtonSize } from './props.js';

/**
 * A size's visual height on this platform. Pure apart from the platform read in {@link touchFloor}.
 *
 * @param size - The Button size.
 * @returns The height in points.
 * @sideEffect Reads the platform.
 */
export const visualHeightOf = (size: ButtonSize): number => (size === 'md' ? touchFloor() : BUTTON_VISUAL_HEIGHT[size]);
