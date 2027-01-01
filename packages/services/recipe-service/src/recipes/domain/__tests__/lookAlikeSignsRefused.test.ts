/** A sign that stands in place of a letter inside a word is refused (FR-053). */
import { describe, expect, it } from 'vitest';

import { lookAlikeSpan } from '../lookAlikeSignsRefused.js';
import { unsafeWordOf } from '../unsafeCharacters.js';

describe('unsafeWordOf, signs in place of a letter', () => {
    it.each([
        'l’huile',
        'col·liflor',
        'kısık',
        'œufs',
        'smør',
        'łosoś',
        'đậu',
        'ﬁlet',
        '２００ｇ',
        '№ 5',
        '180 ℃',
        'əlavə edin',
        'mɛ tɔ ɓe ɗa',
        '½ m² 1ª 2º ① 350°F',
        '250\u202fg',
        'Oui\u202f!',
        // U+202F is how French and Mongolian are written.
        'c.\u202f\u00e0\u202fs. de Dr\u202fOetker',
        '塩\u202f水',
        '\uff08\u026a\uff09',
        '500 g ℮',
        'salt | pepper',
        'gently—don’t overmix',
        'a 10×20 tin, 2× the sauce',
        '塩|胡椒',
        'เกลือ|พริกไทย',
        'LA갈비',
        // Known limit: a plain digit for a letter, which every reader sees.
        'b0il the sa1t',
        'Pasta🇮🇹',
        'イタリア🇮🇹',
        '🇮🇹 pasta',
        'Serve 🍝 👨\u200d🍳',
        'New🆕 and ビタミン🅱',
        // Known limit: a flag used as letters.
        '🇸🇦lt',
        // Known limit: a flag pair parted by an invisible sign reads as a flag.
        'sa🇮\u00ad🇹t',
        // Known limit: a word wholly in boxed letters.
        'ⓢⓐⓛⓣ',
        // Blanks around and between the words of a pronunciation are not words.
        'Say ( ɪ ɪ ɪ )',
        'Say (ɪ  ɪ  ɪ)',
        '\uff08s\u026alt\uff09',
        // A pronunciation of at most three words.
        'Gnocchi (ˈɲɔkːɪ) here',
        'Gnocchi [ɪn ʙɪ ɡoʊ] here',
        'Salt /sɔːlt/ and /ɪ/.',
        'Say (ɪ ɪ ɪ)',
        'Say /ɪ ɪ ɪ/',
        // Inside a pronunciation the sound signs θ, β and χ count as Latin or as Greek.
        'Broth /brɒθ/ and [brɒθ]',
        '(χταπόδι)',
        '(βake)',
    ])('accepts %j', (text) => {
        expect(unsafeWordOf(text)).toBeUndefined();
    });

    it.each([
        ['add sa|t now', 'sa|t'],
        ['o℮l', 'o℮l'],
        ['sa||t', 'sa||t'],
        ['sa\u200d|t', 'sa\u200d|t'],
        ['sa\u0301|t', 'sa\u0301|t'],
        ['塩sa|tを入れて混ぜる', 'sa|t'],
        ['b×tter', 'b×tter'],
        ['ʙutter', 'ʙutter'],
        ['sɪlt', 'sɪlt'],
        ['ꜱᴀʟᴛ', 'ꜱᴀʟᴛ'],
        ['sa🅻t', 'sa🅻t'],
        ['sa🇱t', 'sa🇱t'],
        ['ⓢalt', 'ⓢalt'],
        ['add sa\u2009lt now', 'sa\u2009lt'],
        ['sal\u{1f143}', 'sal\u{1f143}'],
        ['sa\u2005lt', 'sa\u2005lt'],
        ['sa\u2006lt', 'sa\u2006lt'],
        ['sa\u2008lt', 'sa\u2008lt'],
        ['sa\u200alt', 'sa\u200alt'],
        ['sa\u205flt', 'sa\u205flt'],
        ['sa\u0301\u2009lt', 'sa\u0301\u2009lt'],
        ['a/\u026a/ b', '\u026a'],
        ['b /\u026a/a', '\u026a'],
        ['🍲 sa\u00ad|t', 'sa\u00ad|t'],
        ['Say (ɪ ɪ ɪ ɪ)', 'ɪ'],
        ['Say /ɪ ɪ ɪ ɪ/', 'ɪ'],
        // A fraction opens no pronunciation.
        ['1/2 sɪlt 3/4', 'sɪlt'],
    ])('refuses %j', (text, word) => {
        expect(unsafeWordOf(text)).toEqual({ reason: 'lookAlike', word });
    });

    // A pronunciation excuses a sound sign only, not the other two rules.
    it.each([
        ['Salt (s\u202eɔlt)', 'direction', '(sɔlt)'],
        ['Salt (s\u043elt)', 'mixedScripts', 's\u043elt'],
    ])('still asks the pronunciation of %j', (text, reason, word) => {
        expect(unsafeWordOf(text)).toEqual({ reason, word });
    });

    it.each([
        ['brɒθ', 'brɒθ'],
        ['/β\u0430ke/', 'β\u0430ke'],
        ['/th\u0435/', 'th\u0435'],
        ['(one two three brɒθ)', 'brɒθ'],
        ['/brɒ\u0398/', 'brɒ\u0398'],
    ])('refuses the mixed word of %j', (text, word) => {
        expect(unsafeWordOf(text)).toEqual({ reason: 'mixedScripts', word });
    });

    it.each([
        ['sa|t and Th\u0435', 'lookAlike', 'sa|t'],
        ['Th\u0435 and sa|t', 'mixedScripts', 'Th\u0435'],
    ])('answers the first refused word of %j', (text, reason, word) => {
        expect(unsafeWordOf(text)).toEqual({ reason, word });
    });
});

describe('lookAlikeSpan', () => {
    it.each([
        // A sign that looks like a letter needs a Latin letter on both sides.
        'al|',
        '|salt',
        'al\u212e',
        '\u212esalt',
        // A narrow blank between a number and its unit is honest.
        '5\u2009g',
        'g\u20095',
    ])('finds nothing in %j', (text) => {
        expect(lookAlikeSpan(text)).toBeUndefined();
    });

    it.each([
        ['a\u2009b\u2009c', [0, 5]],
        ['a\u2009\u2009b', [0, 4]],
        // The word of another sign ends at a narrow blank.
        ['a\u1d00b\u2009c', [0, 3]],
        ['a\u1d00\u24d1', [0, 3]],
        ['a\u1d001b', [0, 4]],
        ['a\u1d00b', [0, 3]],
        // A pronunciation excuses the sound sign in it, not the same sign after it.
        ['Say (\u026a) and \u026a here', [12, 13]],
    ])('finds the word of %j', (text, span) => {
        expect(lookAlikeSpan(text)).toEqual(span);
    });
});
