/**
 * No rule makes the time grow faster than the length of the text. A character that NFKD makes longer costs more than a
 * plain one, in proportion. A limit in milliseconds cannot tell a slow rule from a busy runner, so each text is timed
 * against a plain text of its own length, back to back, and the fastest of three runs counts. Each row names the slow
 * form of the rules that turns it red.
 */
import { describe, expect, it } from 'vitest';

import { comparisonWords } from '../comparisonWords.js';

/**
 * The most a text may cost, in plain texts of the same length. On a developer machine the rules cost under 0.6, and
 * each slow form costs over 20.
 */
const MAXIMUM_COST_RATIO = 5;

/**
 * Marks above and below in turn, then a sign that NFKD turns into a tatweel and a mark. The marks differ so that the
 * first pass keeps them all: when the tatweel goes, every run joins the next.
 */
const FIFTEEN_MARKS_AND_A_TATWEEL = `${Array.from({ length: 15 }, (_, index) =>
    String.fromCodePoint(index % 2 === 0 ? 0x300 + index / 2 : 0x316 + (index - 1) / 2),
).join('')}\ufe71`;

function fastestOfThree(text: string): number {
    return Math.min(
        ...[0, 1, 2].map(() => {
            const start = performance.now();
            comparisonWords(text);

            return performance.now() - start;
        }),
    );
}

describe('the cost of the slowest texts', () => {
    it.each([
        ['a repeated mark that is kept', `q${'\u0301\u0323'.repeat(100_000)}`],
        ['a removed character that ends a run of marks', `q${'\u0301\u034f\u0323'.repeat(66_000)}`],
        ['a second pass that keeps a repeated mark', `\u092c${FIFTEEN_MARKS_AND_A_TATWEEL.repeat(12_500)}`],
        ['a half-width voicing mark that is not read as a mark', `\u092c${'\u0301\uff9e'.repeat(100_000)}`],
        ['a half-width semi-voicing mark that is not read as a mark', `\u092c${'\u0301\uff9f'.repeat(100_000)}`],
    ])('catches %s', { timeout: 60_000 }, (_name, text) => {
        const plain = fastestOfThree('soup '.repeat(text.length / 5));

        expect(fastestOfThree(text) / plain).toBeLessThan(MAXIMUM_COST_RATIO);
    });
});
