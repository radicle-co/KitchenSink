/**
 * @module @commise/ui/button — the height a medium native secondary `Button` has at a text scale, so a region that must
 * hold one button reads the Button's own geometry and not a number of its own: the label's snapped line, two pill
 * paddings and two outline widths, and never below the size's visual height.
 */
import { PixelRatio } from 'react-native';

import { scaledTypeSize } from '../text/scaledType.js';
import { BUTTON_LABEL_ROLE } from './props.js';
import { BUTTON_OUTLINE_WIDTH, BUTTON_PILL_PADDING_VERTICAL } from './surfacePaint.native.js';
import { visualHeightOf } from './visualHeight.native.js';

/**
 * The height of a medium secondary Button at a text scale.
 *
 * @param fontScale - The system text scale.
 * @returns The medium visual height, or the label line, paddings and outline when that is taller, rounded up to a
 * whole device pixel because iOS lays the label's text box out rounded up to the pixel grid.
 * @sideEffect Reads the platform and the pixel ratio.
 */
export function mediumSecondaryButtonHeight(fontScale: number): number {
    const label = scaledTypeSize(BUTTON_LABEL_ROLE, fontScale).lineHeight;

    const height = Math.max(visualHeightOf('md'), 2 * BUTTON_PILL_PADDING_VERTICAL + label + 2 * BUTTON_OUTLINE_WIDTH);
    const pixels = PixelRatio.get();

    return Math.ceil(height * pixels) / pixels;
}
