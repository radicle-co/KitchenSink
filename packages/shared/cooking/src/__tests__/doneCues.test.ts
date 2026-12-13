/**
 * The precision and recall proof for the doneness-cue path (plan 0016, U1): the hand-labelled corpus run through the
 * whole path (one reading, the language gate, the reader). A non-empty result must equal its label exactly, so one
 * false positive fails. The must-hit rows and the recall floor stop a reader that returns nothing from passing.
 */
import { describe, expect, it } from 'vitest';

import {
    DONE_CUE_POSITIVES,
    DONE_CUE_READABLE,
    DONE_CUE_ROWS,
    type CueGroup,
    type CueRow,
} from '../__fixtures__/doneCues.js';
import { readDonenessCue } from '../doneCue.js';
import { readDuration } from '../duration.js';
import { isEnglishLine } from '../englishLine.js';

/**
 * The share of the lines where a cook reads a cue (a labelled cue, or one a precision rule leaves out) that the path
 * must find. Measured with the 26 lines a precision rule leaves out counted as `lost` rows (qse's record 0016): 57
 * of 127 = 0.449, the same 57 hits over a truer denominator. A ratchet: raising it is free, lowering it (or adding rows
 * that lower the share) is a TEST-CHANGE that needs qse's record.
 */
const RECALL_FLOOR = 0.44;

/** The text of the cue the whole path finds in a line, or `undefined`. */
function cueOf(line: string): string | undefined {
    const reading = readDuration(line);

    if (reading.kind !== 'one' || !isEnglishLine(line)) {
        return undefined;
    }

    const span = readDonenessCue(line, reading);

    return span === undefined ? undefined : line.slice(span.start, span.end);
}

const MINIMUM_ROWS: Readonly<Partial<Record<CueGroup, number>>> = {
    process: 10,
    beforeSpan: 10,
    leftOfTime: 10,
    otherClause: 6,
    conditional: 6,
    timeOrStorage: 4,
    codeSwitch: 8,
    nonEnglish: 12,
    perRepeat: 3,
    border: 3,
};

describe('the corpus', () => {
    it('has 100 to 200 rows, at least half of them traps', () => {
        expect(DONE_CUE_ROWS.length).toBeGreaterThanOrEqual(100);
        expect(DONE_CUE_ROWS.length).toBeLessThanOrEqual(200);
        expect(DONE_CUE_POSITIVES.length * 2).toBeLessThanOrEqual(DONE_CUE_ROWS.length);
    });

    it.each(Object.entries(MINIMUM_ROWS))('the %s trap class holds at least %i rows', (group, minimum) => {
        expect(DONE_CUE_ROWS.filter((row) => row.group === group).length).toBeGreaterThanOrEqual(minimum);
    });

    it('holds at least 10 must-hit rows', () => {
        expect(DONE_CUE_ROWS.filter((row) => row.mustHit).length).toBeGreaterThanOrEqual(10);
    });

    it("gives every row exactly one time, so the reader is handed that line's own reading", () => {
        const wrong = DONE_CUE_ROWS.filter((row) => readDuration(row.line).kind !== 'one').map((row) => row.line);

        expect(wrong).toEqual([]);
    });

    it('labels a cue the cook would read only on rows with no label', () => {
        expect(DONE_CUE_ROWS.filter((row) => row.read !== undefined && row.cue !== undefined)).toEqual([]);
    });

    it('labels each cue as text that is in its line', () => {
        const wrong = DONE_CUE_POSITIVES.filter((row) => !row.line.includes(row.cue ?? '')).map((row) => row.line);

        expect(wrong).toEqual([]);
    });
});

describe('the cue path against the labels', () => {
    it.each(DONE_CUE_ROWS.map((row) => [row.line, row] as const))('%s', (_line, row: CueRow) => {
        expect(cueOf(row.line)).toBe(row.cue);
    });

    it('finds every must-hit cue', () => {
        const missed = DONE_CUE_ROWS.filter((row) => row.mustHit && cueOf(row.line) !== row.cue).map((row) => row.line);

        expect(missed).toEqual([]);
    });

    it('never returns a cue the label does not hold (precision)', () => {
        const wrong = DONE_CUE_ROWS.filter((row) => {
            const found = cueOf(row.line);

            return found !== undefined && found !== row.cue;
        }).map((row) => row.line);

        expect(wrong).toEqual([]);
    });

    it('keeps the recall floor', () => {
        const hits = DONE_CUE_POSITIVES.filter((row) => cueOf(row.line) === row.cue).length;

        expect(hits / DONE_CUE_READABLE.length).toBeGreaterThanOrEqual(RECALL_FLOOR);
    });
});

describe('the numbers the PR reports (plan R1-6)', () => {
    it('counts what each precision rule costs, as a share of the lines where a cook reads a cue', () => {
        const readable = DONE_CUE_READABLE.length;
        const lostTo = (group: CueGroup): number =>
            DONE_CUE_ROWS.filter((row) => row.group === group && row.read !== undefined).length;

        expect({
            readable,
            found: DONE_CUE_POSITIVES.filter((row) => cueOf(row.line) === row.cue).length,
            lostBeforeSpan: lostTo('beforeSpan'),
            lostLeftOfTime: lostTo('leftOfTime'),
            lostNegationOrCondition: lostTo('conditional'),
            lostUnknownWord: lostTo('unknownWord'),
            lostUnknownIngredientWord: DONE_CUE_ROWS.filter((row) => row.ingredientWord).length,
            lostBorder: lostTo('border'),
        }).toEqual({
            readable: 127,
            found: 57,
            lostBeforeSpan: 12,
            lostLeftOfTime: 19,
            lostNegationOrCondition: 6,
            lostUnknownWord: 7,
            lostUnknownIngredientWord: 5,
            lostBorder: 1,
        });
    });
});
