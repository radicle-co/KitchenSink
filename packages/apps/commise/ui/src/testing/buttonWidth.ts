/**
 * @module @commise/ui/testing/button-width — the width a native shared `Button` needs for a label on one line, from the
 * Button's own padding, gap, outline and glyph, and the label's own font file. A fit test asks it whether a label fits
 * the narrowest window, which jsdom cannot answer: it lays nothing out. Test-only: it reads files from disk.
 */
import { nativeButtonChrome, type ButtonParts } from '../button/nativeChrome.js';
import { BUTTON_LABEL_ROLE } from '../button/props.js';
import { scaledTypeSize } from '../text/scaledType.js';
import { nativeTokens } from '../tokens/native.js';
import { asLoadedFace, measureTextWidth } from './measureText.js';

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
