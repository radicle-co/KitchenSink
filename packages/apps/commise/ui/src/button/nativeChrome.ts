/**
 * @module @commise/ui/button-chrome — how much of a native shared `Button` is not its label, and which of a label's forms
 * fits a Button of a known width.
 */
import { firstThatFits, type Labels } from '../lineFit/labelFit.js';
import { grownScale, scaledTypeSize } from '../text/scaledType.js';
import { BUTTON_GLYPH_SIZE, BUTTON_LABEL_ROLE } from './props.js';
import { BUTTON_OUTLINE_WIDTH, BUTTON_PILL_LAYOUT } from './surfacePaint.native.js';

export interface ButtonParts {
    /** The Button draws a glyph. */
    readonly icon: boolean;
    /** Its surface draws the outline. */
    readonly outlined: boolean;
}

/**
 * Everything of a native Button's width that is not its label: the padding, the outline and the glyph with its gap.
 *
 * @param parts - What the Button draws.
 * @param fontScale - The system text scale, which grows the glyph.
 * @returns The width in points.
 */
export function nativeButtonChrome(parts: ButtonParts, fontScale: number): number {
    const glyph = parts.icon
        ? BUTTON_GLYPH_SIZE * grownScale(BUTTON_LABEL_ROLE, fontScale) + Number(BUTTON_PILL_LAYOUT.gap)
        : 0;
    const outline = parts.outlined ? 2 * BUTTON_OUTLINE_WIDTH : 0;

    return glyph + outline + 2 * Number(BUTTON_PILL_LAYOUT.paddingHorizontal);
}

/**
 * The first form of a label that fits a native Button of a width, or the last when none does.
 *
 * @param labels - The forms, longest first.
 * @param width - The Button's width in points.
 * @param fontScale - The system text scale.
 * @param parts - What the Button draws.
 * @returns The form to show. Pure.
 */
export function nativeButtonLabel(labels: Labels, width: number, fontScale: number, parts: ButtonParts): string {
    const { fontSize } = scaledTypeSize(BUTTON_LABEL_ROLE, fontScale);

    return firstThatFits(labels, 'interSemibold', fontSize, width - nativeButtonChrome(parts, fontScale));
}
