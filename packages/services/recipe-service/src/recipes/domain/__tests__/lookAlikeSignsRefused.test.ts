/** A sign that stands in place of a letter inside a word is refused (FR-053). */
import { describe, expect, it } from 'vitest';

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
        ['塩\u202f水', '塩\u202f水'],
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

    it.each([['brɒθ'], ['/β\u0430ke/'], ['/th\u0435/'], ['(one two three brɒθ)'], ['/brɒ\u0398/']])(
        'refuses the mixed word of %j',
        (text) => {
            expect(unsafeWordOf(text)).toBeDefined();
        },
    );

    it.each([
        ['sa|t and Th\u0435', 'lookAlike', 'sa|t'],
        ['Th\u0435 and sa|t', 'mixedScripts', 'Th\u0435'],
    ])('answers the first refused word of %j', (text, reason, word) => {
        expect(unsafeWordOf(text)).toEqual({ reason, word });
    });
});
