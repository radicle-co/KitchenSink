/**
 * @module lineCount — how many lines words take at a width, wrapped word by word on the font's own widths, so no
 * screen measures after layout (KTD5).
 */
import { labelWidth, type LabelFace } from '@commise/ui/label-fit';

/**
 * The lines one paragraph takes. A word wider than the room takes as many lines as it is wide.
 *
 * @param text - The words of the paragraph.
 * @param face - The face they are drawn in.
 * @param fontPx - The size they are drawn at, after text scaling.
 * @param width - The room, in px.
 * @returns The count, at least 1. Pure.
 */
export function lineCount(text: string, face: LabelFace, fontPx: number, width: number): number {
    // A face's reserve is for one label. Taken off the space, a line of words is as wide as `labelWidth(line)`.
    const space = labelWidth('a a', face, fontPx) - 2 * labelWidth('a', face, fontPx);
    let lines = 1;
    let used = 0;

    for (const word of text.split(' ')) {
        const own = labelWidth(word, face, fontPx);
        const wrapped = used > 0 && used + space + own > width;

        if (wrapped) {
            lines += 1;
        }

        used = wrapped || used === 0 ? own : used + space + own;

        if (used > width) {
            const more = Math.ceil(used / width) - 1;

            lines += more;
            used -= more * width;
        }
    }

    return lines;
}
