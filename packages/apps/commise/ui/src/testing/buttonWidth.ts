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

/**
 * The width of a native Button at a text scale.
 *
 * @param label - The visible label, on one line.
 * @param fontScale - The system text scale.
 * @param parts - `icon` when the Button draws a glyph, `outlined` when its surface draws the outline.
 * @returns The width in points.
 * @sideEffect Reads the label's font file on its first use.
 */
export function buttonWidthAt(
    label: string,
    fontScale: number,
    parts: { readonly icon: boolean; readonly outlined: boolean },
): number {
    const face = asLoadedFace(nativeTokens.type[BUTTON_LABEL_ROLE].fontFamily);
    const text = measureTextWidth(label, face, scaledTypeSize(BUTTON_LABEL_ROLE, fontScale).fontSize);
    const glyph = parts.icon
        ? BUTTON_GLYPH_SIZE * grownScale(BUTTON_LABEL_ROLE, fontScale) + Number(BUTTON_PILL_LAYOUT.gap)
        : 0;
    const outline = parts.outlined ? 2 * BUTTON_OUTLINE_WIDTH : 0;

    return text + glyph + outline + 2 * Number(BUTTON_PILL_LAYOUT.paddingHorizontal);
}
