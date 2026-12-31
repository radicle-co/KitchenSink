/** `nameFinder`: where the names of a recipe's ingredient lines stand in a text. */
import { describe, expect, it } from 'vitest';

import { nameFinder } from '../namesInText.js';
import { parseOutputLanguage, type OutputLanguage } from '../outputLanguage.js';

function languageOf(tag: string): OutputLanguage {
    const language = parseOutputLanguage(tag);

    if (language === undefined) {
        throw new Error('not a language tag');
    }

    return language;
}

const found = (names: readonly string[], text: string, tag = 'en'): string[] =>
    nameFinder(names, languageOf(tag))(text).map((hit) => hit.name);

describe('nameFinder', () => {
    it('takes the longer of two names and each occurrence', () => {
        const names = ['butter', 'peanut butter'];

        expect(found(names, 'Mix the peanut butter, then add butter and more butter')).toEqual([
            'peanut butter',
            'butter',
            'butter',
        ]);
    });

    it('answers the place of each name and the spelling of the list', () => {
        expect(nameFinder(['Flour'], languageOf('en'))('Sift flour.')).toEqual([{ at: 5, name: 'Flour' }]);
    });

    it.each([
        [
            'the longer of two names that start at one place',
            ['peanut', 'peanut butter'],
            'peanut butter',
            ['peanut butter'],
        ],
        ['a name the list writes with a space after it', ['flour '], 'Add flour into the bowl.', ['flour ']],
        ['a name in Spanish', ['az\u00facar'], 'Añade az\u00facar.', ['az\u00facar']],
        ['no name inside a word', ['oil'], 'Bring to a boil', []],
        ['no name before the rest of a word', ['salt'], 'salted', []],
        ['a name twice in the list once', ['butter', 'Butter'], 'butter', ['butter']],
        ['a name with a pattern sign', ['salt (fine)'], 'add salt (fine).', ['salt (fine)']],
        ['a name in a script without spaces', ['塩'], '塩を加える', ['塩']],
        ['a name beside letters of such a script', ['oil'], 'をoilを', ['oil']],
        ['a name before a number', ['egg'], '2egg', ['egg']],
    ])('finds %s', (_label, names, text, expected) => {
        expect(found(names, text)).toEqual(expected);
    });

    it.each([
        ['a blank name', ['  ']],
        ['a name of hidden characters', ['\u200b\u2063']],
        ['an empty list', []],
    ])('finds nothing for %s and breaks nothing', (_label, names) => {
        expect(found(names, 'Add salt.')).toEqual([]);
    });

    it('lowers each character by the language', () => {
        expect(found(['ıspanak'], 'Ispanak ekleyin', 'tr')).toEqual(['ıspanak']);
    });

    it('keeps places when a lower case would be longer', () => {
        expect(nameFinder(['oil'], languageOf('en'))('\u0130 oil')).toEqual([{ at: 2, name: 'oil' }]);
    });

    it.each([
        ['a Thai mark after it', ['ไข'], 'ไข\u0e48'],
        ['a mark before it', ['ก'], '\u0e48ก'],
    ])('finds no name with %s', (_label, names, text) => {
        expect(found(names, text)).toEqual([]);
    });

    // Each is a known limit: the word takes an ending or an article that is written onto it.
    it.each([
        ['Russian', ['соль'], 'Добавьте соли'],
        ['Korean', ['소금'], '소금을 넣는다'],
        ['Arabic', ['ملح'], 'أضف الملح'],
        ['Hebrew', ['מלח'], 'להוסיף המלח'],
    ])('does not find a %s name with an ending or an article', (_label, names, text) => {
        expect(found(names, text)).toEqual([]);
    });

    it('does not put a shorter name than the list has', () => {
        expect(found(['all-purpose flour'], 'Add the flour.')).toEqual([]);
    });
});
