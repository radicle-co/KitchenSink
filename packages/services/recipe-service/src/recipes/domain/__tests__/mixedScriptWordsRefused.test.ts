/**
 * A word that mixes scripts is refused, unless it is a number with a unit symbol or each of its parts shows itself as
 * foreign (T163, T197, FR-053).
 */
import { describe, expect, it } from 'vitest';

import { mixedScriptSpan } from '../mixedScriptWordsRefused.js';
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
        // A times sign typed as a letter, between two digits.
        '20x30\u0441\u043c',
        '2X200\u0433',
        '20\u044530cm',
        // A middle dot between two words of one script.
        '\u043a\u0412\u0442\u00b7\u0447',
        '\u0441\u043e\u043b\u044c\u00b7\u043f\u0435\u0440\u0435\u0446',
        '\u05de\u05dc\u05d7\u00b7\u05e4\u05dc\u05e4\u05dc',
        '\u0645\u0644\u062d\u00b7\u0641\u0644\u0641\u0644',
        'เกลือ·พริกไทย',
        'नमक·मिर्च',
        // An ordinal sign typed for the degree sign.
        '180\u00ba\u0421',
        // A unit in capitals, and a number with its unit before another script.
        '\u06f1CM',
        '\u06f1\u066b\u06f1kg',
        '\u06f1\u00b5g',
        '1l\u05d7\u05dc\u05d1',
        // A full stop or a colon parts two words.
        '\u0441\u043e\u043b\u044c.Salt',
        '\u0421\u043e\u043b\u044c:Salt',
        '2.5kg and \u06f2\u066b\u06f5kg',
        // A number and its unit are excused first, also before a word of another script.
        '10\u03bcg\u0441\u043e\u043b\u044c',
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
        ['Th\u0435\u00b7pan', 'Th\u0435\u00b7pan'],
        ['\u0441\u043e\u043b\u044c.S\u0430lt', 'S\u0430lt'],
        ['BBQ\u2019\u043e\u043c', 'BBQ\u2019\u043e\u043c'],
        ['don\u2019\u0442', 'don\u2019\u0442'],
        ['a\u0445b', 'a\u0445b'],
        ['\u03bcg of salt', '\u03bcg'],
        // The Greek mu with no number before it, beside another script.
        ['\u0441\u043e\u043b\u044c\u03bcg', '\u0441\u043e\u043b\u044c\u03bcg'],
        // Invisible signs are removed for the check; the word is the piece of the text as it was stored.
        ['add th\u00ad\u0435 pan', 'th\u00ad\u0435'],
        ['th\u200b\u0435', 'th\u200b\u0435'],
        ['th\u200d\u0435', 'th\u200d\u0435'],
        ['🍲 \u0412a\u00adke it', '\u0412a\u00adke'],
    ])('refuses %j', (text, word) => {
        expect(unsafeWordOf(text)).toEqual({ reason: 'mixedScripts', word });
    });
});

describe('mixedScriptSpan', () => {
    it.each([
        ['(\u03b8) \u0434ab', [4, 7]],
        ['(\u03b8ak) \u0434ab', [6, 9]],
        ['\u0434a5g', [0, 4]],
        ['2x3 \u0434ab', [4, 7]],
        ['5\u00ba \u0434ab', [3, 6]],
    ])('finds the word of %j', (text, span) => {
        expect(mixedScriptSpan(text)).toEqual(span);
    });

    it.each(['1,25kg\u043c\u0443\u043a\u0430', '\u043a\u043e\u0301.ab'])('finds nothing in %j', (text) => {
        expect(mixedScriptSpan(text)).toBeUndefined();
    });
});
