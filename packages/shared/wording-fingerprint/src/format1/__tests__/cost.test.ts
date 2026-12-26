/**
 * No text is slow. The rows are longer than any body the service accepts on purpose: at 100 kB the slow form of the
 * rules also passes the limit, and the test would prove nothing.
 */
import { describe, expect, it } from 'vitest';

import { comparisonWords } from '../comparisonWords.js';

const LIMIT_MS = 1_000;

const MARKS = Array.from({ length: 0x110000 }, (_, codePoint) =>
    codePoint >= 0xd800 && codePoint <= 0xdfff ? '' : String.fromCodePoint(codePoint),
).filter((character) => /\p{M}/u.test(character) && !/\p{DI}/u.test(character));

/** Fifteen marks and a sign that NFKD turns into a tatweel and a mark: two short runs that join. */
const FIFTEEN_MARKS_AND_A_TATWEEL = `${'\u0301\u0323'.repeat(8).slice(0, 15)}\ufe71`;

describe('the cost of the slowest texts', () => {
    it.each([
        ['33,000 of the longest decomposition', '\ufdfa'.repeat(33_000)],
        ['200,000 mixed marks', `q${'\u0301\u0323'.repeat(100_000)}`],
        ['200,000 mixed marks with joiners between them', `q${'\u0301\u034f\u0323'.repeat(66_000)}`],
        ['marks that a removed tatweel joins', `\u092c${FIFTEEN_MARKS_AND_A_TATWEEL.repeat(12_500)}`],
        ['every mark there is, 80 times', `\u092c${MARKS.join('').repeat(80)}`],
        ['every mark there is after a letter, 80 times', `\u092c${MARKS.join('')}`.repeat(80)],
        ['half-width voicing marks', `\u092c${'\u0301\uff9e'.repeat(100_000)}`],
    ])('takes under a second for %s', (_name, text) => {
        const start = performance.now();

        comparisonWords(text);

        expect(performance.now() - start).toBeLessThan(LIMIT_MS);
    });
});
