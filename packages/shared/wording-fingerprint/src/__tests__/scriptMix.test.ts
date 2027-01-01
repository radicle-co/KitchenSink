/**
 * The mixed-script rule of UTS #39 on each word: a word is flagged when no one script holds all its characters. The
 * expected words are literal.
 */
import { describe, expect, it } from 'vitest';

import { mixedScriptSegments, mixedScriptWords, mixesHonestly } from '../scriptMix.js';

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

describe('mixedScriptSegments', () => {
    it('gives each flagged word with its place in the text', () => {
        expect(mixedScriptSegments('🍲 Th\u0435 and \u0412ake')).toEqual([
            { word: 'Th\u0435', index: 3 },
            { word: '\u0412ake', index: 11 },
        ]);
    });
});

describe('mixesHonestly', () => {
    it.each([
        ['an Arabic article before a Latin word', 'الـBBQ'],
        ['a Hebrew article before a Latin word', 'סודהBBQ'],
        ['a Thai word joined to Latin', 'น้ำตาลDHA'],
        ['Latin between two Thai words', 'น้ำ200mlแล้ว'],
        ['Latin between Thai words without blanks', 'ใส่BBQซอส'],
        ['two Latin words between Thai ones', 'ใส่ครีม50gและนม100ml'],
        ['Thai around a brand', 'ชีสCheddarขูด'],
        ['Lao', 'ຕື່ມນ້ຳ200mlແລ້ວ'],
        ['Burmese', 'ရေ200mlထည့်'],
        ['Khmer', 'បន្ថែមទឹក200mlហើយ'],
        ['a Persian number after a Latin letter', 'B۱۲'],
        ['one foreign letter that every reader sees', 'chงick'],
    ])('excuses %s', (_name, word) => {
        expect(mixedScriptWords(word)).not.toEqual([]);
        expect(mixesHonestly(word)).toBe(true);
    });

    it.each([
        ['an Arabic alef that reads as l', 'اil'],
        ['the same at the end', 'oiا'],
        ['the same between letters', 'saاt'],
        ['a Persian one between letters', 'sa۱t'],
        ['an Arabic one before letters', '٥il'],
        ['a Hebrew vav before a brand', 'וBBQ'],
        ['a Latin o between Thai letters', 'ใส่oลง'],
        ['a Cyrillic e', 'th\u0435'],
        ['a Cyrillic letter that no Latin one looks like', '\u0436gh'],
        ['a Greek capital that no Latin one looks like', '\u03a9fix'],
        ['a Greek mu before g', 'a\u03bcg'],
        ['a mark of another script on Latin letters', 'a\u0483b'],
    ])('does not excuse %s', (_name, word) => {
        expect(mixesHonestly(word)).toBe(false);
    });
});
