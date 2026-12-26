/**
 * @module labelledPillHeight — the one rule for how tall a native Button with a one-line label is: its label's snapped
 * line, two pill paddings and two outline widths, never below a floor, rounded up to a whole device pixel.
 */
import { PixelRatio } from 'react-native';

import { scaledTypeSize } from '../text/scaledType.js';
import { BUTTON_LABEL_ROLE } from './props.js';
import { BUTTON_PILL_PADDING_VERTICAL } from './surfacePaint.native.js';

/**
 * The height of a labelled pill at a text scale.
 *
 * @param floor - The size's visual height.
 * @param outline - The outline width the surface draws; 0 for none.
 * @param fontScale - The system text scale.
 * @returns The floor, or the label line, paddings and outlines when that is taller, rounded up to a whole device pixel
 * because iOS lays the label's text box out rounded up to the pixel grid.
 * @sideEffect Reads the pixel ratio.
 */
export function labelledPillHeight(floor: number, outline: number, fontScale: number): number {
    const label = scaledTypeSize(BUTTON_LABEL_ROLE, fontScale).lineHeight;
    const height = Math.max(floor, 2 * BUTTON_PILL_PADDING_VERTICAL + label + 2 * outline);
    const pixels = PixelRatio.get();

    return Math.ceil(height * pixels) / pixels;
}
