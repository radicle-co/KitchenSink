/**
 * @module endTitleFit tests — the end title keeps to one line, or says the short words (D215).
 */
import { describe, expect, it } from 'vitest';

import { endTitleFit } from '../endTitleFit.js';

const SHORT = 'All done';

describe('endTitleFit', () => {
    it.each<[string, string, { width: number; height: number; scale: number }, string]>([
        ['one line keeps the count', 'All 2 steps done', { width: 390, height: 844, scale: 1 }, 'All 2 steps done'],
        ['a second line gives the short words', 'All 2 steps done', { width: 320, height: 568, scale: 2 }, SHORT],
        [
            'many steps at normal text keep the count',
            'All 12 steps done',
            { width: 390, height: 844, scale: 1 },
            'All 12 steps done',
        ],
        ['a phone at large text is short', 'All 12 steps done', { width: 390, height: 844, scale: 2 }, SHORT],
    ])('%s', (_name, full, room, expected) => {
        expect(endTitleFit(full, SHORT, room)).toBe(expected);
    });
});
