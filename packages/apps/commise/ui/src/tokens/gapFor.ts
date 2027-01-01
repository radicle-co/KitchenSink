/**
 * @module tokens/gapFor — the gap beside text that grows with it (spec section 4, D142 and D160): a floor, or a part of
 * the larger line height beside the gap, rounded up to the 4 px grid.
 *
 * @pattern Policy — one pure rule, with a web projection computed from it
 */
import { pxToRemUnit } from './emit.js';
import { typeRole, type TypeRole } from './typography.js';

const RULES = {
    within: { floor: 8, part: 1 / 4 },
    between: { floor: 16, part: 1 / 2 },
    section: { floor: 24, part: 3 / 4 },
} as const;

/** Parts of one group, groups, or sections. */
export type GapRole = keyof typeof RULES;

/**
 * The gap in px. Pure.
 *
 * @param role - How closely the two things belong together.
 * @param lineHeight - The larger line height beside the gap, after text scaling. Pass the unsnapped leading
 *     (`scaledLeading`): the iOS snap sits a hair above the grid, and rounding up would add 4 px.
 */
export function gapFor(role: GapRole, lineHeight: number): number {
    const { floor, part } = RULES[role];

    return Math.ceil(Math.max(floor, lineHeight * part) / 4) * 4;
}

/**
 * The web form of {@link gapFor}: the straight line through its values at 100% and at 200% text, at most 4 px off
 * between them (4.8 px for a section gap beside a 20 px line). It follows the reader's text size with no JavaScript, and needs no CSS `round()`, which Chrome 111
 * does not have. Pure.
 *
 * @param role - How closely the two things belong together.
 * @param type - The type role with the larger line beside the gap.
 */
export function gapCss(role: GapRole, type: Exclude<TypeRole, 'figureInline'>): string {
    const { lineHeight } = typeRole[type];
    const single = gapFor(role, lineHeight);
    const double = gapFor(role, lineHeight * 2);

    return `calc(${String(2 * single - double)}px + ${pxToRemUnit(double - single)})`;
}
