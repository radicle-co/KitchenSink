/** CL-651: the web half of the line fit, a CSS step down and the words set apart to break. */
import { describe, expect, it } from 'vitest';

import { hangingThresholdStyle, lineEms, lineSegments as segmentsIn, stepDownStyle } from '../webLineFit.js';

const SHY = '\u00ad';
const lineSegments = (text: string, wideEm: number) => segmentsIn(text, wideEm, 'readingBody');

describe('stepDownStyle', () => {
    // "Worcestershire." is the widest word, 7.53 em: at the 28 px role that is 13.20 rem.
    it('steps the focus line down to readingBody when the row is narrower than its widest word', () => {
        expect(stepDownStyle('Add Worcestershire.')).toEqual({
            fontSize: 'clamp(1.125rem, calc((100cqi - 0rem - 13.20rem + 0.01px) * 1000), 1.75rem)',
            lineHeight: 'clamp(1.75rem, calc((100cqi - 0rem - 13.20rem + 0.01px) * 1000), 2.25rem)',
        });
    });
});

describe('lineEms', () => {
    it('gives a width in em of the role’s own size at the web text scale', () => {
        expect(lineEms(236, 2, 'readingBody')).toBeCloseTo(6.56, 2);
        expect(lineEms(236, 2, 'stepText')).toBeCloseTo(4.21, 2);
    });
});

describe('lineSegments', () => {
    it('leaves a line of short words as one piece', () => {
        expect(lineSegments('Stir the pan.', 6)).toEqual([{ text: 'Stir the pan.', wide: false, start: 0 }]);
    });

    it('does not set apart a word exactly as wide as the row holds', () => {
        expect(lineSegments('漢'.repeat(8), 8)[0]?.wide).toBe(false);
    });

    it('sets apart, with soft hyphens, only a word that could be wider than a row', () => {
        const segments = lineSegments('Add Worcestershire now', 6);

        expect(segments.map(({ wide }) => wide)).toEqual([false, true, false]);
        expect(segments.map(({ start }) => start)).toEqual([0, 4, 18]);
        expect(segments[1]?.text).toContain(SHY);
        expect(segments.map(({ text }) => text.replaceAll(SHY, '')).join('')).toBe('Add Worcestershire now');
    });

    it.each(['350\u00a0°F/180\u00a0°C', '350-375°F'])('keeps %j in one piece', (unit) => {
        const [segment, ...others] = lineSegments(unit, 1);

        expect(others).toEqual([]);
        expect(segment.wide).toBe(true);
    });
});

// R2.7: the row's container query counts 8 em of this size, so the query also asks for the widest word.
describe('hangingThresholdStyle', () => {
    it('leaves the size alone when every word is under 8 em', () => {
        expect(hangingThresholdStyle('Stir it in.', 'readingBody')).toBeUndefined();
    });

    // A character the width table lacks counts 1 em, so eight of them are exactly 8 em.
    it('leaves the size alone for a word of exactly 8 em', () => {
        expect(hangingThresholdStyle('漢'.repeat(8), 'readingLarge')).toBeUndefined();
    });

    it('grows the size so 8 em of it holds the widest word', () => {
        expect(hangingThresholdStyle('Add Kirschwasserbrandy.', 'readingBody')).toEqual({ fontSize: '1.404rem' });
    });
});
