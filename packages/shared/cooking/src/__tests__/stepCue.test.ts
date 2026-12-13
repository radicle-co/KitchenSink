/**
 * The facade (plan 0016, U1 step 5): length, source line, language gate, reader, in a fixed order that fails closed.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { countGraphemes } from 'unicode-segmenter/grapheme';

import { DONE_CUE_ROWS } from '../__fixtures__/doneCues.js';
import { lineOfGraphemes } from '../__fixtures__/graphemeLines.js';
import { CUE_RULES, type CueRuleSet, type CueRules } from '../cueRules.js';
import { readDuration } from '../duration.js';
import { isEnglishLine } from '../englishLine.js';
import { CUE_LINE_MAX_GRAPHEMES, stepCueLine } from '../stepCue.js';

const JUICES = 'Roast for 40 minutes, until the juices run clear.';

const input = (lines: readonly string[], timerSeconds: number | undefined, lineIndex: number | null = null) => ({
    lines,
    timerSeconds,
    lineIndex,
    language: 'en' as const,
});

describe('stepCueLine', () => {
    it('quotes the source line itself, not a copy (AE1)', () => {
        const lines = ['Preheat.', JUICES];

        expect(stepCueLine(input(lines, 2_400))).toBe(lines[1]);
    });

    it('gives none for a process phrase (AE2)', () => {
        expect(stepCueLine(input(['Simmer for 10 minutes until combined.'], 600))).toBeUndefined();
    });

    it('gives none when the cue is on another line (AE10)', () => {
        const lines = ['Roast for 40 minutes.', 'The juices should run clear when it is done.'];

        expect(stepCueLine(input(lines, 2_400))).toBeUndefined();
    });

    it('quotes line 1 when it holds the time and the cue (AE11)', () => {
        const lines = ['Roast the chicken whole.', JUICES];

        expect(stepCueLine(input(lines, 2_400, 1))).toBe(JUICES);
    });

    it('gives none when two lines hold the stored time (AE14)', () => {
        const lines = ['Roast 20 minutes.', 'Rest 20 minutes, until the juices run clear.'];

        expect(stepCueLine(input(lines, 1_200))).toBeUndefined();
    });

    it('gives none when a stored line index disagrees or is past the lines (R1a)', () => {
        expect(stepCueLine(input([JUICES], 2_400, 1))).toBeUndefined();
        expect(stepCueLine(input([JUICES], 2_400, 5))).toBeUndefined();
    });

    it('gives none for a line that is not English (AE5)', () => {
        expect(stepCueLine(input(["Cuire 40 minutes, jusqu'à ce que le jus soit clair."], 2_400))).toBeUndefined();
    });

    it('gives none, and does not throw, for a language the table lacks', () => {
        expect(stepCueLine(input([JUICES], 2_400), {})).toBeUndefined();
    });

    it("reads only the table's own entries, never an inherited one", () => {
        class InheritingTable {
            declare readonly en?: CueRuleSet;
        }
        Object.setPrototypeOf(InheritingTable.prototype, CUE_RULES);
        const inheriting: CueRules = new InheritingTable();

        expect(stepCueLine(input([JUICES], 2_400), inheriting)).toBeUndefined();
    });

    it('gives none for a catalog language whose table entry is the fallback', () => {
        expect(stepCueLine(input([JUICES], 2_400), { en: 'fallback' })).toBeUndefined();
    });

    it('asks the rule set of the language for the gate and the reader', () => {
        const real = CUE_RULES.en;

        expect(stepCueLine(input([JUICES], 2_400), { en: real })).toBe(JUICES);
        expect(stepCueLine(input([JUICES], 2_400), { en: { ...real, isLineInLanguage: () => false } })).toBeUndefined();
        expect(stepCueLine(input([JUICES], 2_400), { en: { ...real, readCue: () => undefined } })).toBeUndefined();
    });

    describe('the length cap is in graphemes (AE6)', () => {
        it('names its cap', () => {
            expect(CUE_LINE_MAX_GRAPHEMES).toBe(160);
        });

        it('shows a real cue at exactly 160 graphemes', () => {
            const line = lineOfGraphemes(160);

            expect(countGraphemes(line)).toBe(160);

            expect(line).not.toHaveLength(countGraphemes(line));
            expect(stepCueLine(input([line], 2_400))).toBe(line);
        });

        it("shows today's body at 161, never a cut quote", () => {
            expect(stepCueLine(input([lineOfGraphemes(161)], 2_400))).toBeUndefined();
        });
    });

    it('returns a decomposed accent unchanged (R2-2)', () => {
        const line = 'Sauté the onions for 5 minutes until golden.';
        const found = stepCueLine(input([line], 300));

        expect(found).toBe(line);
        expect(found).toContain('́');
    });

    it('never throws, and returns only a line of the step that passes the gate and the cap', () => {
        const rows = DONE_CUE_ROWS.map((row) => row.line);
        const cueRows = DONE_CUE_ROWS.filter((row) => row.cue !== undefined).map((row) => row.line);
        let defined = 0;

        fc.assert(
            fc.property(
                fc.array(fc.oneof(fc.string(), fc.constantFrom(...rows)), { maxLength: 5 }),
                fc.constantFrom(...cueRows),
                fc.boolean(),
                fc.option(fc.integer({ min: -2, max: 8 }), { nil: null }),
                (others, cueLine, own, drawnIndex) => {
                    // Draws with `own` put a labelled cue line first and take the stored length from it, so the
                    // reader is reached on some of them (not all: a stranger index or a second line with the same time
                    // gives none); the stored index is then that line's own or a stranger.
                    const lines = own ? [cueLine, ...others] : others;
                    const reading = readDuration(lines[0] ?? '');
                    const timerSeconds = own && reading.kind === 'one' ? reading.seconds : undefined;
                    const lineIndex = own && drawnIndex !== null && drawnIndex % 2 === 0 ? 0 : drawnIndex;
                    const found = stepCueLine({ lines, timerSeconds, lineIndex, language: 'en' });

                    if (found !== undefined) {
                        defined += 1;
                        expect(lines.some((line) => line === found)).toBe(true);
                        expect(isEnglishLine(found)).toBe(true);
                        expect(countGraphemes(found)).toBeLessThanOrEqual(160);
                    }
                },
            ),
        );

        expect(defined).toBeGreaterThan(0);
    });

    it('agrees with every corpus label, with the timer read from the line itself', () => {
        const wrong = DONE_CUE_ROWS.filter((row) => {
            const reading = readDuration(row.line);
            const found = reading.kind === 'one' ? stepCueLine(input([row.line], reading.seconds)) : undefined;

            return (found !== undefined) !== (row.cue !== undefined);
        }).map((row) => row.line);

        expect(wrong).toEqual([]);
    });
});
