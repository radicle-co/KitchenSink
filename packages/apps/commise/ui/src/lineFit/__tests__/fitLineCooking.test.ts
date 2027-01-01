/**
 * The cooking page's line roles (`specs/008-cooking-mode/plan.md` section 11): each hyphenates in its own face and at its own size, and keeps its
 * role. Only `readingLarge` ever steps down.
 *
 * Mutation lens: step `stepText` down, measure it with the Regular table, or draw a hyphen beside a digit, and a row
 * fails.
 */
import { describe, expect, it } from 'vitest';

import { boxRoomAt, fitLine, fitRow, lineFaceOf } from '../fitLine.js';
import { hangingThresholdStyle, lineSegments } from '../webLineFit.js';
import { softHyphenate } from '../softHyphenate.js';
import { wordWidthEm } from '../wordWidth.js';

const SHY = '\u00ad';
/** The text column of a 320 px phone. */
const ROW = 320 - 2 * 16;

describe('fitLine, the cooking page roles', () => {
    it('breaks a long step word at a hyphen point and keeps the step at its full size', () => {
        const fitted = fitLine('temperature', ROW, 'stepText', 2);

        expect(fitted.typeRole).toBe('stepText');
        expect(fitted.text).toContain(SHY);
        expect(fitted.text.replaceAll(SHY, '')).toBe('temperature');

        for (const piece of fitted.text.split(SHY)) {
            expect(wordWidthEm(`${piece}-`, 'manropeSemibold') * 56).toBeLessThanOrEqual(ROW);
        }
    });

    // Wider in Manrope SemiBold than in Inter Regular: the step is measured in its own face.
    it('measures the step in Manrope, not in the Regular table', () => {
        const width = wordWidthEm('temperature', 'manropeSemibold') * 28;

        expect(width).toBeGreaterThan(wordWidthEm('temperature', 'interRegular') * 28);
        expect(fitLine('temperature', width, 'stepText', 1).text).toBe('temperature');
        expect(fitLine('temperature', width - 0.01, 'stepText', 1).text).toContain(SHY);
    });

    it('draws no hyphen beside a digit in a temperature at 200% text', () => {
        expect(fitLine('350-375°F/175-190°C', ROW, 'stepText', 2).text).not.toContain(SHY);
    });

    it.each(['body', 'meta'] as const)('keeps a long word of a %s line in that role', (role) => {
        const fitted = fitLine('Schwarzwälderkirschtorte', 100, role, 2);

        expect(fitted.typeRole).toBe(role);
        expect(fitted.text).toContain(SHY);
    });

    it('keeps the step role on a ticked row too', () => {
        expect(fitRow('temperature', ROW, 'stepText', 2, 8).typeRole).toBe('stepText');
    });
});

describe('the web pieces in the step face', () => {
    const between = (wordWidthEm('temperature', 'interRegular') + wordWidthEm('temperature', 'manropeSemibold')) / 2;

    it('sets apart a word that is too wide only in the face it is drawn in', () => {
        expect(lineSegments('temperature', between, 'readingBody').map(({ wide }) => wide)).toEqual([false]);
        expect(lineSegments('temperature', between, 'stepText').map(({ wide }) => wide)).toEqual([true]);
    });

    it('grows the hanging threshold by the step face’s width of the widest word', () => {
        const word = 'Schwarzwälderkirschtorte';
        const rem = (wordWidthEm(word, 'manropeSemibold') * 28) / 8 / 16;

        expect(hangingThresholdStyle(word, 'stepText')).toEqual({
            fontSize: `${String(Math.ceil(rem * 1000) / 1000)}rem`,
        });
    });
});

describe('the face and the cap, inside the fit', () => {
    // "ture-" fits this room in Inter Regular and not in Manrope SemiBold, so only the step's own face splits it.
    const ture = (wordWidthEm('ture-', 'interRegular') + wordWidthEm('ture-', 'manropeSemibold')) / 2;

    it('splits a pattern piece that is too wide only in the face it is drawn in', () => {
        expect(softHyphenate('temperature', ture, 'manropeSemibold')).toContain(`tu${SHY}re`);
        expect(softHyphenate('temperature', ture, 'interRegular')).not.toContain(`tu${SHY}re`);
        expect(lineSegments('temperature', ture, 'stepText')[0]?.text).toContain(`tu${SHY}re`);
    });

    // Android's join of the pieces of a long part measures in the same face: "fahrtsge" fills half a 9 em row in Inter.
    it('joins the pieces of a long part in the face it is drawn in', () => {
        const word = 'Donaudampfschifffahrtsgesellschaftskapitänsmützenhalterung';

        expect(softHyphenate(word, 9, 'manropeSemibold')).toContain(`fahrts${SHY}ge`);
        expect(softHyphenate(word, 9, 'interRegular')).toContain(`fahrtsge`);
    });

    it('keeps a hanging indent by the width in the step face', () => {
        const word = 'Schwarzwälderkirschtorte';
        const column = wordWidthEm(word, 'manropeSemibold') * 28;
        const row = column + boxRoomAt('stepText', 1, 8);

        expect(fitRow(word, row + 0.01, 'stepText', 1, 8).hanging).toBe(true);
        expect(fitRow(word, row - 0.01, 'stepText', 1, 8).hanging).toBe(false);
    });

    it.each(['body', 'meta'] as const)('measures a %s line in Inter Regular', (role) => {
        expect(lineFaceOf(role)).toBe('interRegular');
    });

    it('grows the step no further than 200% text', () => {
        const width = wordWidthEm('temperature', 'manropeSemibold') * 56;

        expect(fitLine('temperature', width, 'stepText', 3).text).toBe('temperature');
    });
});
