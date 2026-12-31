/**
 * @module @commise/ui/testing/button-width — the width a native shared `Button` needs for a label on one line, from the
 * Button's own padding, gap, outline and glyph, and the label's own font file. A fit test asks it whether a label fits
 * the narrowest window, which jsdom cannot answer: it lays nothing out. Test-only: it reads files from disk.
 */
import { BUTTON_GLYPH_SIZE, BUTTON_LABEL_ROLE } from '../button/props.js';
import { BUTTON_OUTLINE_WIDTH, BUTTON_PILL_LAYOUT } from '../button/surfacePaint.native.js';
import { grownScale, scaledTypeSize } from '../text/scaledType.js';
import { nativeTokens } from '../tokens/native.js';
import { asLoadedFace, measureTextWidth } from './measureText.js';

/** What a native Button draws beside its label. */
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
 * The width of a native Button at a text scale.
 *
 * @param label - The visible label, on one line.
 * @param fontScale - The system text scale.
 * @param parts - What the Button draws.
 * @returns The width in points.
 * @sideEffect Reads the label's font file on its first use.
 */
export function buttonWidthAt(label: string, fontScale: number, parts: ButtonParts): number {
    const face = asLoadedFace(nativeTokens.type[BUTTON_LABEL_ROLE].fontFamily);

    return (
        measureTextWidth(label, face, scaledTypeSize(BUTTON_LABEL_ROLE, fontScale).fontSize) +
        nativeButtonChrome(parts, fontScale)
    );
}
