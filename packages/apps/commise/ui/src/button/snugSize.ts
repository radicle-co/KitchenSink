/**
 * @module @commise/ui/button — the size of an `lgSnug` button, from the one place its fits read.
 *
 * @pattern Policy — pure measures a layout rule reads before it draws
 */
import { labelWidth } from '../lineFit/labelFit.js';
import { typeRole } from '../tokens/typography.js';
import { BUTTON_GLYPH_SIZE, BUTTON_LABEL_ROLE, BUTTON_VISUAL_HEIGHT } from './props.js';

/** One leading of 1.5 rem and 8 px above and under it: the words never touch the curve. */
const LEADING = 24;
const BLOCK_PAD = 8;
const INLINE_PAD = 12;
const GLYPH_GAP = 8;

/**
 * The height at a text scale.
 *
 * @param scale - The system text scale.
 * @returns The height in px. Pure.
 */
export const snugButtonHeight = (scale: number): number =>
    Math.max(BUTTON_VISUAL_HEIGHT.lgSnug, LEADING * scale + 2 * BLOCK_PAD);

/**
 * The width of a button with no drawn edge, as every one on the cooking page is.
 *
 * @param scale - The system text scale.
 * @param label - The words, or nothing for a sign alone, which is as wide as it is high.
 * @param glyph - Whether a sign stands beside the words.
 * @returns The width in px. Pure.
 */
export function snugButtonWidth(scale: number, label?: string, glyph = false): number {
    const height = snugButtonHeight(scale);

    if (label === undefined) {
        return height;
    }

    const words = labelWidth(label, 'interSemibold', typeRole[BUTTON_LABEL_ROLE].size * scale);
    const sign = glyph ? BUTTON_GLYPH_SIZE * scale + GLYPH_GAP : 0;

    return Math.max(height, words + sign + 2 * INLINE_PAD);
}
