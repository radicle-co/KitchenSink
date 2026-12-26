/**
 * @module largePrimaryButtonHeight (exported by @commise/ui/layout) — the height a large native primary `Button` has at
 * a text scale, so arithmetic about a screen that holds one (the alarm's Stop) reads the Button's own geometry. A
 * primary draws no outline.
 */
import { labelledPillHeight } from './labelledPillHeight.native.js';
import { visualHeightOf } from './visualHeight.native.js';

/**
 * The height of a large primary Button at a text scale.
 *
 * @param fontScale - The system text scale.
 * @returns The large visual height, or the padded label line when that is taller.
 * @sideEffect Reads the platform and the pixel ratio.
 */
export function largePrimaryButtonHeight(fontScale: number): number {
    return labelledPillHeight(visualHeightOf('lg'), 0, fontScale);
}
