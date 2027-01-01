/**
 * @module @commise/ui/line-fit — how a cooking line is drawn so that no word is cut or broken unmarked (CL-651). A
 * `readingLarge` line whose longest word is wider than its row drops to `readingBody`, never lower; every other role
 * keeps its size. A word too wide for the size it is drawn at gets break points. Separately, a row drops its hanging
 * indent when the column beside the box is narrow or does not hold the line's widest word.
 *
 * Pure: a width in and a role out, so no screen measures after layout.
 *
 * @pattern Policy — one pure rule for both platforms
 */
import { checkBoxSideAt } from '../checkBoxGlyph/props.js';
import { grownScale } from '../text/scaledType.js';
import { typeRole } from '../tokens/typography.js';
import { AFTER_DASH, BREAKS, SOFT_HYPHEN, ZERO_WIDTH_SPACE } from './breaks.js';
import { softHyphenate } from './softHyphenate.js';
import { widestWordEm, wordWidthEm, type LabelFace } from './wordWidth.js';

export { ZERO_WIDTH_SPACE };

/** The roles a cooking line is set in. */
export type LineRole = 'readingLarge' | 'readingBody' | 'stepText' | 'body' | 'meta';

/** The face a role's words are measured in: the display roles are Manrope, the reading roles Inter Regular. */
export const lineFaceOf = (role: LineRole): LabelFace =>
    typeRole[role].face === 'display' ? 'manropeSemibold' : 'interRegular';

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
 * @param rowWidth - The whole row's width, in points.
 * @param role - The role the line has when its words fit.
 * @param scale - The system text scale.
 * @returns The role, and the text with break points in the words that cannot fit.
 */
export function fitLine(
    text: string,
    rowWidth: number,
    role: LineRole,
    scale: number,
): { readonly typeRole: LineRole; readonly text: string } {
    const face = lineFaceOf(role);
    const fits = (word: string, size: number): boolean => wordWidthEm(word, face) * size <= rowWidth;
    // Only `readingLarge` has a smaller role to step to. Every other line keeps its size and breaks.
    const stepsDown = role === 'readingLarge' && widestWordEm(text, face) * sizeOf(role, scale) > rowWidth;
    const fitted = stepsDown ? 'readingBody' : role;
    const size = sizeOf(fitted, scale);

    return {
        typeRole: fitted,
        text: text
            .split(BREAKS)
            .map((word) => (fits(word, size) ? word : softHyphenate(word, rowWidth / size, face)))
            .join('')
            .replace(AFTER_DASH, ZERO_WIDTH_SPACE),
    };
}

/**
 * What a text asks of Android, which by default breaks at a soft hyphen and draws no hyphen. Only a text that holds one
 * asks: a text without one is left alone.
 */
export const androidHyphenation = (drawn: string): 'normal' | undefined =>
    drawn.includes(SOFT_HYPHEN) ? 'normal' : undefined;

/**
 * Whether the column alone lets a row keep its hanging indent, decided on the role the line has before any step down,
 * so a smaller line never brings the indent back.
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
 * How a cooking line row draws: the role and the words, fitted to the whole row, then whether it keeps its hanging
 * indent. It does only when the column beside the box holds 8 em and every word of the line, so no word is hyphenated
 * to keep an indent.
 *
 * @param text - The line.
 * @param rowWidth - The whole row's width, in points.
 * @param role - The role the line has when its words fit.
 * @param scale - The system text scale.
 * @param gap - The space between the box and the words, in points.
 * @returns The layout, the role, and the text with its break points.
 */
export function fitRow(
    text: string,
    rowWidth: number,
    role: LineRole,
    scale: number,
    gap: number,
): { readonly hanging: boolean; readonly typeRole: LineRole; readonly text: string } {
    const columnOf = (drawn: LineRole): number => rowWidth - boxRoomAt(drawn, scale, gap);
    const fitted = fitLine(text, rowWidth, role, scale);
    const size = sizeOf(fitted.typeRole, scale);
    const hanging =
        keepsHangingIndent(columnOf(role), role, scale) &&
        widestWordEm(text, lineFaceOf(role)) * size <= columnOf(fitted.typeRole);

    return { hanging, ...fitted };
}
