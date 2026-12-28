/**
 * @module @commise/ui/line-fit — how a cooking line is drawn so that no word is cut or broken unmarked (CL-651). A line
 * whose longest word is wider than its row drops from `readingLarge` to `readingBody`, never lower; a word too wide even
 * there gets soft hyphens. Separately, a row whose column beside the box is narrow drops its hanging indent.
 *
 * Pure: a width in and a role out, so no screen measures after layout.
 *
 * @pattern Policy — one pure rule for both platforms
 */
import { checkBoxSideAt } from '../checkBoxGlyph/props.js';
import { grownScale } from '../text/scaledType.js';
import { typeRole } from '../tokens/typography.js';
import { BREAKS } from './breaks.js';
import { softHyphenate } from './softHyphenate.js';
import { wordWidthEm } from './wordWidth.js';

/** The roles a cooking line is set in. */
export type LineRole = 'readingLarge' | 'readingBody';

/** The fewest em of its own size the column beside the box holds before the row gives up its hanging indent. */
export const HANGING_INDENT_MIN_EM = 8;

/** The size a role is drawn at under a system text scale. Pure. */
const sizeOf = (role: LineRole, scale: number): number => typeRole[role].size * grownScale(role, scale);

/** The width the box and its gap take beside a line, which a hanging row's column loses. Pure. */
export const boxRoomAt = (role: LineRole, scale: number, gap: number): number => checkBoxSideAt(role, scale) + gap;

/**
 * The role a line is set in and the text to draw.
 *
 * @param text - The line.
 * @param rowWidth - The width the words are drawn in, in points: the row, or the column beside the box.
 * @param role - The role the line has when its words fit.
 * @param scale - The system text scale.
 * @returns The role, and the text with soft hyphens in the words that cannot fit.
 */
export function fitLine(
    text: string,
    rowWidth: number,
    role: LineRole,
    scale: number,
): { readonly typeRole: LineRole; readonly text: string } {
    const words = text.split(BREAKS);
    const fits = (word: string, size: number): boolean => wordWidthEm(word) * size <= rowWidth;
    const fitted = words.every((word) => fits(word, sizeOf(role, scale))) ? role : 'readingBody';
    const size = sizeOf(fitted, scale);

    return {
        typeRole: fitted,
        text: words.map((word) => (fits(word, size) ? word : softHyphenate(word, rowWidth / size))).join(''),
    };
}

/**
 * Whether a row keeps its hanging indent, decided on the role the line has before any step down, so a smaller line never
 * brings the indent back.
 *
 * @param columnWidth - The width beside the box, in points.
 * @param role - The line's unstepped role.
 * @param scale - The system text scale.
 * @returns `true` when the column holds at least 8 em.
 */
export function keepsHangingIndent(columnWidth: number, role: LineRole, scale: number): boolean {
    return columnWidth >= HANGING_INDENT_MIN_EM * sizeOf(role, scale);
}

/**
 * How a cooking line row draws: whether it keeps its hanging indent, then the role and the words, fitted to the width
 * they are drawn in. In a hanging row that is the column beside the box, whose size follows the role.
 *
 * @param text - The line.
 * @param rowWidth - The whole row's width, in points.
 * @param role - The role the line has when its words fit.
 * @param scale - The system text scale.
 * @param gap - The space between the box and the words, in points.
 * @returns The layout, the role, and the text with soft hyphens in the words that cannot fit.
 */
export function fitRow(
    text: string,
    rowWidth: number,
    role: LineRole,
    scale: number,
    gap: number,
): { readonly hanging: boolean; readonly typeRole: LineRole; readonly text: string } {
    const columnOf = (drawn: LineRole): number => rowWidth - boxRoomAt(drawn, scale, gap);
    const hanging = keepsHangingIndent(columnOf(role), role, scale);

    if (!hanging) {
        return { hanging, ...fitLine(text, rowWidth, role, scale) };
    }

    const fitted = fitLine(text, columnOf(role), role, scale);

    // Stepped down, the box is smaller, so the column is wider: fit the words to that one.
    return {
        hanging,
        ...(fitted.typeRole === role ? fitted : fitLine(text, columnOf(fitted.typeRole), fitted.typeRole, scale)),
    };
}
