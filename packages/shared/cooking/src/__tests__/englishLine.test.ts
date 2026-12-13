/**
 * The whole-line English allow-list (plan 0016, KTD4, R2-2): every word outside numbers, units and punctuation must be
 * on the list, checked on an NFC copy, with the line itself never changed.
 */
import { describe, expect, it } from 'vitest';

import { ENGLISH_LINE_ROWS } from '../__fixtures__/englishLineRows.js';
import { isEnglishLine } from '../englishLine.js';
import { ENGLISH_LINE_WORDS } from '../englishWords.js';

describe('isEnglishLine rows', () => {
    it.each(ENGLISH_LINE_ROWS.map((row) => [row.why, row] as const))('%s', (_why, row) => {
        expect(isEnglishLine(row.line)).toBe(row.english);
    });
});

/** Cooking words of the other languages the app may meet. None may be on the English list. */
const FOREIGN_COOKING_WORDS = [
    'faire',
    'cuire',
    'dorer',
    'jusqu',
    'four',
    'doré',
    'hornear',
    'dorar',
    'sofreír',
    'quemar',
    'hasta',
    'esté',
    'cuocere',
    'forno',
    'doratura',
    'backen',
    'goldbraun',
    'minuten',
    'bhuno',
    'jaye',
    'masala',
    'chhod',
    'asse',
    'dourar',
    'kunnes',
    'piecz',
    'cuisson',
    'retire',
];

describe('the word list', () => {
    it.each(FOREIGN_COOKING_WORDS.filter((word) => word !== 'four').map((word) => [word] as const))(
        'does not hold the foreign word %s',
        (word) => {
            expect(ENGLISH_LINE_WORDS.has(word)).toBe(false);
        },
    );

    it('holds every word as lower case, with no spaces', () => {
        const wrong = [...ENGLISH_LINE_WORDS].filter((word) => word !== word.toLowerCase() || /\s/u.test(word));

        expect(wrong).toEqual([]);
    });

    it('holds accented words only in NFC form', () => {
        const wrong = [...ENGLISH_LINE_WORDS].filter((word) => word !== word.normalize('NFC'));

        expect(wrong).toEqual([]);
    });
});

describe('the unit, loanword and strip rules (qse round 1)', () => {
    it('reads a unit word as English', () => {
        expect(isEnglishLine('Add 200 grams of flour.')).toBe(true);
    });

    it('reads a loanword as English', () => {
        expect(isEnglishLine('Add the crème fraîche.')).toBe(true);
    });

    it.each(['a\uFE0Fnd', 'Stir a350 degreesnd stir'])('does not join letters across a stripped mark in %j', (line) => {
        expect(isEnglishLine(line)).toBe(false);
    });
});
