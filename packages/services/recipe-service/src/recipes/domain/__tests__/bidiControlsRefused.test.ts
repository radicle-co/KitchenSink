/**
 * A text with a control that changes the direction of writing is refused, on the raw text and before any cleaning
 * (T160, FR-053).
 */
import { describe, expect, it } from 'vitest';

import { unsafeWordOf } from '../unsafeCharacters.js';

const CONTROLS = [
    '\u202a',
    '\u202b',
    '\u202c',
    '\u202d',
    '\u202e',
    '\u2066',
    '\u2067',
    '\u2068',
    '\u2069',
    '\u200e',
    '\u200f',
    '\u061c',
];

describe('unsafeWordOf, direction controls', () => {
    it.each(CONTROLS)('refuses %j and names the word without it', (control) => {
        expect(unsafeWordOf(`Stir we${control}ll now`)).toEqual({ reason: 'direction', word: 'well' });
    });

    it('refuses a reversed step wrapped in U+202E', () => {
        expect(unsafeWordOf('\u202eruolf eht ddA\u202c')).toEqual({ reason: 'direction', word: 'ruolf' });
    });

    it('does not part a word at U+FEFF, which no reader sees', () => {
        expect(unsafeWordOf('we\ufeffll\u202e now')).toEqual({ reason: 'direction', word: 'we\ufeffll' });
    });

    it('gives an empty word for a control that stands alone', () => {
        expect(unsafeWordOf('Stir \u200f well')).toEqual({ reason: 'direction', word: '' });
    });

    it('answers the direction before a disguised word that stands earlier', () => {
        expect(unsafeWordOf('sa|t and w\u202eell')).toEqual({ reason: 'direction', word: 'well' });
    });

    it('accepts a text without them', () => {
        expect(unsafeWordOf('Stir the soup. אל תשכח את המלח')).toBeUndefined();
    });
});
