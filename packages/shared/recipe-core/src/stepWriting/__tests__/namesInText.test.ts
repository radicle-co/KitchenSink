/** `nameFinder`: where the names of a recipe's ingredient lines stand in a text. */
import { describe, expect, it } from 'vitest';

import { makeOutputLanguage } from '../__fixtures__/makeOutputLanguage.js';
import { nameFinder } from '../namesInText.js';

const found = (names: readonly string[], text: string, tag = 'en'): string[] =>
    nameFinder(names, makeOutputLanguage(tag))(text).map((hit) => hit.name);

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
        expect(nameFinder(['Flour'], makeOutputLanguage('en'))('Sift flour.')).toEqual([
            { at: 5, length: 5, name: 'Flour' },
        ]);
    });

    it.each([
        [
            'the longer of two names that start at one place',
            ['peanut', 'peanut butter'],
            'peanut butter',
            ['peanut butter'],
        ],
        ['a name the list writes with a space after it', ['flour '], 'Add flour into the bowl.', ['flour ']],
        ['a Han name after a Han letter', ['面粉'], '加入100g面粉', ['面粉']],
        ['a Han name after a unit', ['塩'], '100g塩を加える', ['塩']],
        ['a Thai name after a Thai letter', ['เกลือ'], 'ใส่เกลือ', ['เกลือ']],
        ['a Khmer name after a Khmer letter', ['អំបិល'], 'ដាក់អំបិល', ['អំបិល']],
        ['a name beside a Han letter', ['oil'], '塩oil塩', ['oil']],
        ['a name beside Hiragana', ['oil'], 'をoil', ['oil']],
        ['a name beside Katakana', ['oil'], 'ヲoil', ['oil']],
        ['a name beside Thai', ['oil'], 'กoil', ['oil']],
        ['a name beside Lao', ['oil'], 'ກoil', ['oil']],
        ['a name beside Khmer', ['oil'], 'កoil', ['oil']],
        ['a name beside Myanmar', ['oil'], 'ကoil', ['oil']],
        ['a name the list has with a hidden character', ['fl\u200bour'], 'Add flour.', ['fl\u200bour']],
        ['a Han name before a Latin letter', ['塩'], '塩oil', ['塩']],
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

    it('answers the length the name takes in the text', () => {
        expect(nameFinder(['flour '], makeOutputLanguage('en'))('flour 5 g')).toEqual([
            { at: 0, length: 5, name: 'flour ' },
        ]);
    });

    it('lowers each character by the language', () => {
        expect(found(['ıspanak'], 'Ispanak ekleyin', 'tr')).toEqual(['ıspanak']);
    });

    it('keeps places when a lower case would be longer', () => {
        expect(nameFinder(['oil'], makeOutputLanguage('en'))('\u0130 oil')).toEqual([
            { at: 2, length: 3, name: 'oil' },
        ]);
    });

    it.each([
        ['a Thai mark after it', ['ไข'], 'ไข\u0e48'],
        ['a mark before it', ['oil'], '\u0301oil'],
        ['the rest of a word of a script with spaces', ['नम'], 'नमक'],
        ['a Thai mark that makes another word', ['ไข'], 'ไข่'],
    ])('finds no name with %s', (_label, names, text) => {
        expect(found(names, text)).toEqual([]);
    });

    // Each is a known limit: the word takes an ending or an article that is written onto it.
    it.each([
        ['English', ['egg'], '2 eggs'],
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
