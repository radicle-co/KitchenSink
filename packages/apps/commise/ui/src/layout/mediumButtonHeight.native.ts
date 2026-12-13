/**
 * @module @commise/ui/layout — the height a medium native `Button` has at a text scale, so a region that must hold one
 * button reads the Button's own geometry and not a number of its own: the label draws as `cardTitle` at the capped
 * scale between two vertical paddings (`BUTTON_PILL_LAYOUT`), and never below the touch floor.
 *
 * @pattern Specification — a pure function of the platform floor and the text scale
 */
import { cappedFontScale } from '../text/fontScaleCap.js';
import { nativeTokens } from '../tokens/native.js';
import { typeRole } from '../tokens/typography.js';
import { touchFloor } from './touchFloor.native.js';

/**
 * The height of a medium Button's pill at a text scale. Pure apart from the platform read in {@link touchFloor}.
 *
 * @param fontScale - The system text scale.
 * @returns The floor, or two paddings plus one label line at the capped scale (never under 1), whichever is taller.
 * @sideEffect Reads the platform.
 */
export function mediumButtonHeight(fontScale: number): number {
    const labelLine = typeRole.cardTitle.lineHeight * Math.max(1, cappedFontScale(fontScale));

    return Math.max(touchFloor(), 2 * nativeTokens.spacing[2] + labelLine);
}
