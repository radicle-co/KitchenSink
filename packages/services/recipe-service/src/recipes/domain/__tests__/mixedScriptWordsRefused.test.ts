/**
 * A word that mixes scripts is refused, unless it is a number with a unit symbol or each of its parts shows itself as
 * foreign (T163, T197, FR-053).
 */
import { describe, expect, it } from 'vitest';

import { unsafeWordOf } from '../unsafeCharacters.js';

describe('unsafeWordOf, mixed scripts', () => {
    it.each([
        'Bibimbap (비빔밥)',
        'борщ',
        '食べる',
        '350°F and ½',
        'Add 10\u03bcg of B12',
        'Add 10\u00b5g of B12',
        'قالب \u06f1\u06f5cm',
        '\u0665cm',
        '\u06f1kg شکر',
        '\u06f2\u066b\u06f5kg شکر',
        'الـBBQ',
        'دجـاج',
        'סודהBBQ',
        'น้ำตาลDHA',
        'เติมน้ำ200mlแล้วคนให้เข้ากัน',
        'ใส่BBQซอสลงไป',
        'ใส่ครีม50gและนม100mlคนให้เข้ากัน',
        'ชีสCheddarขูด',
        'ຕື່ມນ້ຳ200mlແລ້ວ',
        'ရေ200mlထည့်',
        'បន្ថែមទឹក200mlហើយ',
        'เกลือ น้ำตาล และMSG',
        'MSGและเกลือ',
        'Lサイズの卵',
        'ビタミンC',
        'LA갈비',
        'B\u06f1\u06f2',
        'chงick',
        'Stir the\u3164\u0441\u043e\u043b\u044c',
        'soft\u00adware',
    ])('accepts %j', (text) => {
        expect(unsafeWordOf(text)).toBeUndefined();
    });

    it.each([
        ['Th\u0435 pan', 'Th\u0435'],
        ['add اil now', 'اil'],
        ['oiا', 'oiا'],
        ['saاt', 'saاt'],
        ['sa\u06f1t', 'sa\u06f1t'],
        ['\u0665il', '\u0665il'],
        ['וBBQ', 'וBBQ'],
        ['ใส่oลง', 'ใส่oลง'],
        ['\u06f1il', '\u06f1il'],
        ['\u03bcg of salt', '\u03bcg'],
        // Invisible signs are removed for the check; the word is the piece of the text as it was stored.
        ['add th\u00ad\u0435 pan', 'th\u00ad\u0435'],
        ['th\u200b\u0435', 'th\u200b\u0435'],
        ['th\u200d\u0435', 'th\u200d\u0435'],
        ['🍲 \u0412a\u00adke it', '\u0412a\u00adke'],
    ])('refuses %j', (text, word) => {
        expect(unsafeWordOf(text)).toEqual({ reason: 'mixedScripts', word });
    });
});
