/**
 * The one gap rule of the cooking redesign (spec section 4, D142 and D160), and its web form.
 *
 * Mutation lens: change a floor or a fraction, round down or to the nearest step, or draw the web line through other
 * sizes than 100% and 200%, and a row fails.
 */
import { describe, expect, it } from 'vitest';

import { gapCss, gapFor, type GapRole } from '../gapFor.js';
import { typeRole } from '../typography.js';

const ROLES: readonly GapRole[] = ['within', 'between', 'section'];

describe('gapFor', () => {
    // [line height, within, between, section], typed from spec section 4.
    it.each([
        [12, 8, 16, 24],
        [20, 8, 16, 24],
        [36, 12, 20, 28],
        [72, 20, 36, 56],
    ] as const)('beside a %s px line is %s, %s and %s', (lineHeight, within, between, section) => {
        expect(ROLES.map((role) => gapFor(role, lineHeight))).toEqual([within, between, section]);
    });
});

describe('gapCss', () => {
    it('draws the stepText gaps as the straight line through 100% and 200%', () => {
        expect(ROLES.map((role) => gapCss(role, 'stepText'))).toEqual([
            'calc(4px + 0.5rem)',
            'calc(4px + 1rem)',
            'calc(0px + 1.75rem)',
        ]);
    });

    const sized = Object.entries(typeRole).flatMap(([name, spec]) =>
        typeof spec.lineHeight === 'number' ? [[name as Parameters<typeof gapCss>[1], spec.lineHeight] as const] : [],
    );

    /** What a browser computes for the value at a root text size of `scale` times 16 px. */
    function at(css: string, scale: number): number {
        const [, px, rem] = /^calc\((-?[\d.]+)px \+ (-?[\d.]+)rem\)$/u.exec(css) ?? [];

        return Number(px) + Number(rem) * 16 * scale;
    }

    it.each(sized)(
        'beside %s equals gapFor at both ends of the text range, and stays within 4 px between',
        (type, lineHeight) => {
            for (const role of ROLES) {
                const css = gapCss(role, type);
                // The floor bends gapFor most for a section gap beside a 20 px line: 28.8 against 24 at 160%.
                const bound = role === 'section' && lineHeight === 20 ? 4.8 : 4;

                expect(at(css, 1)).toBe(gapFor(role, lineHeight));
                expect(at(css, 2)).toBe(gapFor(role, lineHeight * 2));

                for (let scale = 1; scale <= 2; scale += 0.05) {
                    expect(Math.abs(at(css, scale) - gapFor(role, lineHeight * scale))).toBeLessThanOrEqual(
                        bound + 1e-9,
                    );
                }
            }
        },
    );
});
