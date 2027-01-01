/**
 * The detector over the real library, and the vote's examples through it. One file loads the library, so that a test run
 * loads its data once.
 */
import { describe, expect, it } from 'vitest';

import { languageProfile } from '../languageProfile.js';
import { checkAnswerLanguage, decideLanguage } from '../languageVote.js';
import { parseOutputLanguage, type OutputLanguage } from '../outputLanguage.js';
import { sentenceDetector } from '../sentenceDetector.js';

function tag(code: string): OutputLanguage {
    const language = parseOutputLanguage(code);

    if (language === undefined) {
        throw new Error(`no language: ${code}`);
    }

    return language;
}

const decide = (steps: readonly string[], pageLanguage?: string, ingredientNames: readonly string[] = []) =>
    decideLanguage({ steps, ingredientNames, pageLanguage }, sentenceDetector);

const check = (steps: readonly string[], language: string) =>
    checkAnswerLanguage({ steps, ingredientNames: [], language: tag(language) }, sentenceDetector);

const SPANISH = [
    'Calentar el aceite en una sartén grande a fuego medio.',
    'Añadir la cebolla picada y cocinar hasta que esté dorada.',
    'Dejar reposar la masa bajo un paño hasta que doble su tamaño.',
];
const ENGLISH = [
    'Heat the oil in a large pan over medium heat.',
    'Add the chopped onion and cook until golden.',
    'Let the dough rest under a towel until it doubles.',
    'Bake for twenty minutes until the top is golden.',
    'Stir the sauce gently and season it to taste.',
    'Serve at once while it is still hot and fresh.',
];
const ENGLISH_LINE = 'Serve hot with rice or naan.';
const HINDI = [
    'एक बड़े बर्तन में तेल गरम करें।',
    'कटा हुआ प्याज डालें और सुनहरा होने तक भूनें।',
    'फिर टमाटर और मसाले डालकर अच्छी तरह मिलाएँ।',
    'ढककर धीमी आँच पर दस मिनट तक पकाएँ।',
];
const DANISH = [
    'Varm olien op i en stor pande ved middel varme.',
    'Hak løget fint og steg det til det er gyldent.',
    'Tilsæt melet og saltet og rør godt rundt.',
];
const CHINESE = ['拌匀。', '充分搅拌。', '烤二十分钟。', '把洋葱切碎。', '加入面粉和盐。'];

describe('the sentence detector', () => {
    it('knows 60 languages, each with a language profile', () => {
        const languages = [...sentenceDetector.languages];

        expect(languages).toHaveLength(60);
        expect(languages.filter((language) => languageProfile(language) === undefined)).toEqual([]);
    });

    it.each([
        ['Tagalog in its short form', 'Igisa ang sibuyas at bawang sa mainit na mantika hanggang mabango.', 'fil'],
        ['Norwegian as no', 'Varm oljen i en stor stekepanne på middels varme.', 'no'],
        ['Chinese as zh', '把油烧热后放入切好的洋葱翻炒至金黄色。', 'zh'],
    ])('names %s', (_label, text, language) => {
        expect(sentenceDetector.read(text)?.language).toBe(language);
    });

    it('gives a language the margin of its whole score when no other has one', () => {
        const reading = sentenceDetector.read('Το νερό βράζει γρήγορα');

        expect(reading?.language).toBe('el');
        expect(reading?.margin).toBeGreaterThan(0.5);
    });

    it('names nothing for a text with no letters', () => {
        expect(sentenceDetector.read('180 , ')).toBeUndefined();
    });

    it('gives the same answer for the same text', () => {
        expect(sentenceDetector.read(SPANISH[0] ?? '')).toEqual(sentenceDetector.read(SPANISH[0] ?? ''));
    });
});

describe('the vote over the library', () => {
    it('names Spanish steps, also on a page that says en', () => {
        expect(decide(SPANISH)).toBe('es');
        expect(decide(SPANISH, 'en')).toBe('es');
        expect(decide(SPANISH, 'es-MX')).toBe('es');
    });

    it('keeps Spanish with two short English sentences', () => {
        expect(decide([...SPANISH, 'Stir well with a spoon.', 'Serve it warm.'])).toBe('es');
    });

    it.each([
        ['Hindi', HINDI, 'hi'],
        ['Danish', DANISH, 'da'],
    ])('lets one English line decide nothing in a %s recipe', (_label, steps, page) => {
        const recipe = [...steps, ENGLISH_LINE];

        expect(decide(recipe, page)).toBe(page);
        expect(decide(recipe)).not.toBe('en');
        expect(decide(recipe, 'en')).not.toBe('en');
    });

    it('keeps Chinese for five short steps and one English line', () => {
        expect(decide([...CHINESE, ENGLISH_LINE])).toBe('zh');
    });

    it('never names Thai for English steps with one long Thai line', () => {
        expect(decide([...ENGLISH, 'เสิร์ฟร้อนๆ กับข้าวสวยและผักดองรสเปรี้ยวหวานที่เตรียมไว้'])).not.toBe('th');
    });

    it('passes a good Hindi answer with one English line, and refuses an English one', () => {
        expect(check([...HINDI, ENGLISH_LINE], 'hi')).toBe('passes');
        expect(check(ENGLISH, 'es')).toBe('wrongLanguage');
        expect(check(['Mix the dry stuff.', 'Add the fresh milk.', 'Stir until smooth.'], 'es')).toBe('wrongLanguage');
    });

    it('uses the page for two very short steps only when it is the best guess', () => {
        const guess = sentenceDetector.read('Mix.\nBake.')?.language;

        expect(decide(['Mix.', 'Bake.'], 'en-GB')).toBe(guess === 'en' ? 'en' : undefined);
        expect(decide(['Mix.', 'Bake.'], 'nl')).toBe(guess === 'nl' ? 'nl' : undefined);
        expect(decide(['Mix.', 'Bake.'])).toBeUndefined();
    });

    it('does not count the ingredient names, in whatever script they are', () => {
        const names = ['長ねぎのみじん切りと生姜のすりおろし', '濃口醤油と本みりんと料理酒'];
        const steps = ENGLISH.slice(0, 3).map((step) => `${step} ${names.join(' ')} ${names.join(' ')}`);

        expect(decide(steps, undefined, names)).toBe('en');
        expect(
            decide(
                SPANISH.map((step) => `${step} ${names.join(' ')}`),
                undefined,
                names,
            ),
        ).toBe('es');
    });

    it('answers Norwegian for a page that says nb, as for one that says no', () => {
        const steps = ['Varm oljen i en stor stekepanne på middels varme.', 'La deigen hvile under et klede.'];

        expect(decide(steps, 'nb')).toBe('no');
        expect(decide(steps, 'no')).toBe('no');
    });

    it('answers nothing on a page in a language it does not know, and ignores a tag that names none', () => {
        expect(decide(SPANISH, 'id')).toBeUndefined();
        expect(decide(SPANISH, 'mul')).toBe('es');
    });

    it('does not let English hashtags outweigh two short Spanish steps', () => {
        const hashtags =
            '#easyrecipe #homemade #dinnerideas #foodie #yummy #comfortfood #quickmeals #cooking #tasty #delicious';

        expect(decide(['Calentar el aceite en la sartén.', 'Añadir la cebolla picada.', hashtags])).toBe('es');
    });

    it.each([
        ['one long sentence', 'stir the sauce '.repeat(14_000)],
        ['very many sentences', 'Mix. '.repeat(40_000)],
        ['hash signs', '#'.repeat(200_000)],
        ['at signs', '@'.repeat(200_000)],
        ['dots', 'a.'.repeat(100_000)],
        ['web prefixes', 'www.'.repeat(50_000)],
        ['slashes', '//a'.repeat(66_000)],
        ['schemes', 'http:'.repeat(40_000)],
        ['numbers with units', '25 min '.repeat(28_000)],
        ['spaces', ' '.repeat(200_000)],
    ])('reads 200,000 characters of %s within a second', (_label, text) => {
        const names = Array.from({ length: 100 }, (_, index) => `ingredient number ${'x'.repeat(index % 20)}`);
        const start = performance.now();

        decide([text], 'en', names);

        expect(performance.now() - start).toBeLessThan(1_000);
    });

    it('reads 2,000 steps with 100 names within a second', () => {
        const names = Array.from({ length: 100 }, (_, index) => `ingredient ${'x'.repeat(index)}`);
        const start = performance.now();

        decide(
            Array.from({ length: 2_000 }, () => 'Stir the sauce gently and season it to taste, then serve it hot.'),
            'en',
            names,
        );

        expect(performance.now() - start).toBeLessThan(1_000);
    });
});
