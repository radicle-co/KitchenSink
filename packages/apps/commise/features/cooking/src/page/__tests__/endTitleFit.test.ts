/**
 * @module endTitleFit tests — the end title keeps to two lines, or says the short words (D215).
 */
import { describe, expect, it } from 'vitest';

import { endTitleFit } from '../endTitleFit.js';

const SHORT = 'All done';

describe('endTitleFit', () => {
    it.each<[string, string, { width: number; height: number; scale: number }, string]>([
        [
            'two lines on a small page keep the count',
            'All 2 steps done',
            { width: 320, height: 568, scale: 2 },
            'All 2 steps done',
        ],
        ['a third line gives the short words', 'All 12 steps done', { width: 320, height: 568, scale: 2 }, SHORT],
        [
            'a phone at normal text keeps the count',
            'All 12 steps done',
            { width: 390, height: 844, scale: 1 },
            'All 12 steps done',
        ],
        [
            'a title of few steps that needs three lines is short too',
            'Alle 2 Schritte erledigt',
            { width: 320, height: 568, scale: 2 },
            SHORT,
        ],
    ])('%s', (_name, full, room, expected) => {
        expect(endTitleFit(full, SHORT, room)).toBe(expected);
    });
});
