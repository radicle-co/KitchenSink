/**
 * The cooking page's line roles (plan 0019, KTD6): each hyphenates in its own face and at its own size, and keeps its
 * role. Only `readingLarge` ever steps down.
 *
 * Mutation lens: step `stepText` down, measure it with the Regular table, or draw a hyphen beside a digit, and a row
 * fails.
 */
import { describe, expect, it } from 'vitest';

import { fitLine, fitRow } from '../fitLine.js';
import { hangingThresholdStyle, lineSegments } from '../webLineFit.js';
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

        expect(width).toBeGreaterThan(wordWidthEm('temperature') * 28);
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
    const between = (wordWidthEm('temperature') + wordWidthEm('temperature', 'manropeSemibold')) / 2;

    it('sets apart a word that is too wide only in the face it is drawn in', () => {
        expect(lineSegments('temperature', between).map(({ wide }) => wide)).toEqual([false]);
        expect(lineSegments('temperature', between, 'manropeSemibold').map(({ wide }) => wide)).toEqual([true]);
    });

    it('grows the hanging threshold by the step face’s width of the widest word', () => {
        const word = 'Schwarzwälderkirschtorte';
        const rem = (wordWidthEm(word, 'manropeSemibold') * 28) / 8 / 16;

        expect(hangingThresholdStyle(word, 'stepText')).toEqual({
            fontSize: `${String(Math.ceil(rem * 1000) / 1000)}rem`,
        });
    });
});
