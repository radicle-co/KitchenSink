/**
 * The one line a step's stored timer came from (plan 0016, KTD1, R1b, R1a, R3-1): exactly ONE line of the step has a
 * reading of kind `one` whose seconds equal the stored length. Zero or two or more give none.
 */
import { describe, expect, it } from 'vitest';

import { sourceLineOf } from '../sourceLine.js';

describe('sourceLineOf', () => {
    it('finds the one line whose single time equals the stored length, by identity', () => {
        const lines = ['Preheat the oven.', 'Roast for 40 minutes, until the juices run clear.'];
        const found = sourceLineOf({ lines, timerSeconds: 2_400, lineIndex: null });

        expect(found?.index).toBe(1);
        expect(found?.line).toBe(lines[1]);
        expect(found?.reading).toMatchObject({ kind: 'one', seconds: 2_400 });
    });

    it('returns the line that holds the time, not line 0 (AE11)', () => {
        const lines = ['Season the meat.', 'Roast for 40 minutes.'];

        expect(sourceLineOf({ lines, timerSeconds: 2_400, lineIndex: null })?.index).toBe(1);
    });

    it('returns none when no line reads the stored length', () => {
        expect(
            sourceLineOf({ lines: ['Roast for 40 minutes.'], timerSeconds: 1_800, lineIndex: null }),
        ).toBeUndefined();
    });

    it('returns none when two lines read the stored length (AE14)', () => {
        const lines = ['Roast 20 minutes.', 'Rest 20 minutes, until the juices run clear.'];

        expect(sourceLineOf({ lines, timerSeconds: 1_200, lineIndex: null })).toBeUndefined();
    });

    it('does not count a line with two times', () => {
        const lines = ['Roast 20 minutes, then rest 20 minutes.', 'Bake for 20 minutes.'];

        expect(sourceLineOf({ lines, timerSeconds: 1_200, lineIndex: null })?.index).toBe(1);
    });

    it('matches a range on its low end', () => {
        const found = sourceLineOf({ lines: ['Bake for 20 to 25 minutes.'], timerSeconds: 1_200, lineIndex: null });

        expect(found?.reading).toMatchObject({ seconds: 1_200, highSeconds: 1_500 });
        expect(
            sourceLineOf({ lines: ['Bake for 20 to 25 minutes.'], timerSeconds: 1_500, lineIndex: null }),
        ).toBeUndefined();
    });

    it('returns none without a stored length', () => {
        expect(
            sourceLineOf({ lines: ['Roast for 40 minutes.'], timerSeconds: undefined, lineIndex: null }),
        ).toBeUndefined();
    });

    it('returns none for a step with no lines', () => {
        expect(sourceLineOf({ lines: [], timerSeconds: 60, lineIndex: null })).toBeUndefined();
    });

    it('keeps a per-repeat reading on the result for the reader to refuse', () => {
        const found = sourceLineOf({ lines: ['Fry 3 minutes per side.'], timerSeconds: 180, lineIndex: null });

        expect(found?.reading.perRepeat).toBe(true);
    });

    describe('with a stored line index (R1a)', () => {
        const lines = ['Season.', 'Roast for 40 minutes.', 'Rest.'];

        it('accepts an index equal to the derived line', () => {
            expect(sourceLineOf({ lines, timerSeconds: 2_400, lineIndex: 1 })?.index).toBe(1);
        });

        it('returns none when the stored index names another line', () => {
            expect(sourceLineOf({ lines, timerSeconds: 2_400, lineIndex: 0 })).toBeUndefined();
            expect(sourceLineOf({ lines, timerSeconds: 2_400, lineIndex: 2 })).toBeUndefined();
        });

        it('returns none for an index past the lines or below zero', () => {
            expect(sourceLineOf({ lines, timerSeconds: 2_400, lineIndex: 3 })).toBeUndefined();
            expect(sourceLineOf({ lines, timerSeconds: 2_400, lineIndex: -1 })).toBeUndefined();
        });
    });

    it('returns none when the line has no time at all, even with no stored length', () => {
        expect(sourceLineOf({ lines: ['Stir well.'], timerSeconds: undefined, lineIndex: null })).toBeUndefined();
    });
});
