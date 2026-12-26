/**
 * The mixed-script rule of UTS #39 on each word: a word is flagged when no one script holds all its characters. The
 * expected words are literal.
 */
import { describe, expect, it } from 'vitest';

import { mixedScriptWords } from '../scriptMix.js';

describe('mixedScriptWords', () => {
    it('flags a Latin word with one Cyrillic letter, as written', () => {
        expect(mixedScriptWords('Th\u0435 pan')).toEqual(['Th\u0435']);
    });

    it.each([
        ['Korean after a Latin word', 'Bibimbap (비빔밥)'],
        ['Han with Hiragana', '食べる'],
        ['Han with Katakana', '歯ブラシ'],
        ['digits and a unit', '350°F'],
        ['a fraction', '½'],
        ['Latin beside Hangul', 'LA갈비'],
        ['a Latin letter beside Katakana', 'Mサイズ'],
        ['a Cyrillic word', 'борщ'],
        // The segmenter keeps a Han letter and a Hangul tone mark together: one Korean word.
        ['Han with a Hangul tone mark', '中\u302e'],
        // The segmenter keeps the masu mark and a Bopomofo letter together.
        ['a Japanese sign with a Bopomofo letter', '\u303c\u3105'],
        ['digits after a letter', 'B12'],
        ['a joiner between two Latin letters', 'a\u200db'],
    ])('passes %s', (_name, text) => {
        expect(mixedScriptWords(text)).toEqual([]);
    });

    it.each([
        ['an Arabic article before a Latin word', '\u0627\u0644\u0640BBQ'],
        ['a Greek mu in a unit', '10\u03bcg'],
        ['a Thai word joined to Latin', 'น้ำตาลDHA'],
        ['a Persian digit before a unit', '\u06f1kg'],
        ['a Korean tone mark and a Japanese voicing mark', '中\u302e\u3099'],
        ['the same with a Chinese tone mark between them', '中\u302e\u302a\u3099'],
    ])('flags %s', (_name, word) => {
        expect(mixedScriptWords(`salt ${word} oil`)).toEqual([word]);
    });

    it('returns the flagged words in order, with their capitals', () => {
        expect(mixedScriptWords('\u0412ake and Th\u0435')).toEqual(['\u0412ake', 'Th\u0435']);
    });

    it('passes a word of letters that 17.0.0 does not assign: they are one unknown script', () => {
        expect(mixedScriptWords('\u0378\u0378 pan')).toEqual([]);
    });
});
