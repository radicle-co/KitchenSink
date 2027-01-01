/**
 * The vote and the answer check, with a stand-in detector: it reads a sentence by its first character, so that a row can
 * give any language, margin and length by hand.
 */
import { describe, expect, it } from 'vitest';

import { makeOutputLanguage } from '../__fixtures__/makeOutputLanguage.js';
import { checkAnswerLanguage, decideLanguage, languageOf, MIN_MARGIN, type LanguageDetector } from '../languageVote.js';
import { languageProfile } from '../languageProfile.js';

const KNOWN = new Set(
    ['en', 'es', 'hi', 'da', 'de', 'fr', 'it', 'nl', 'no', 'hr', 'sr', 'ms', 'zh', 'ja', 'he', 'fil'].map(
        makeOutputLanguage,
    ),
);
const SURE = MIN_MARGIN;
const DOUBTED = MIN_MARGIN / 2;

/** A stand-in detector: `marks` gives the reading of each first character. It notes each text it is given. */
function standIn(marks: Readonly<Record<string, [string, number] | undefined>>, seen: string[] = []): LanguageDetector {
    return {
        languages: KNOWN,
        read: (text) => {
            seen.push(text);
            const reading = marks[text.trim().charAt(0)];

            return reading === undefined ? undefined : { language: makeOutputLanguage(reading[0]), margin: reading[1] };
        },
    };
}

/** One step of one sentence: `letters` times `mark`. */
const say = (mark: string, letters = 20): string => mark.repeat(letters);

const MARKS: Record<string, [string, number]> = {
    e: ['en', SURE],
    s: ['es', SURE],
    f: ['fr', SURE],
    g: ['de', SURE],
    d: ['da', SURE],
    n: ['no', SURE],
    r: ['sr', SURE],
    c: ['hr', SURE],
    m: ['ms', SURE],
    ж: ['sr', SURE],
    中: ['zh', SURE],
    h: ['hi', DOUBTED],
    i: ['hi', SURE],
    x: ['es', DOUBTED],
};

const decide = (steps: readonly string[], pageLanguage?: string, names: readonly string[] = []): string | undefined =>
    decideLanguage({ steps, ingredientNames: names, pageLanguage }, standIn(MARKS));

const check = (steps: readonly string[], language: string, names: readonly string[] = []): string =>
    checkAnswerLanguage({ steps, ingredientNames: names, language: makeOutputLanguage(language) }, standIn(MARKS));

describe('languageOf', () => {
    it.each([
        ['es-MX', 'es'],
        ['en_US', 'en'],
        [' EN-gb ', 'en'],
        ['iw', 'he'],
        ['cmn-Hans', 'zh'],
        ['sr-Latn', 'sr'],
        ['zh-Hant-TW', 'zh'],
        ['zh_Hant_TW', 'zh'],
        ['tl', 'fil'],
        ['nb', 'no'],
        ['nn-NO', 'nn'],
        ['yue', 'yue'],
    ])('reads %s as %s', (written, language) => {
        expect(languageOf(written)).toBe(language);
    });

    it.each(['mul', 'zxx', 'und', 'mis', 'x-foo', 'english', 'en,fr', '  ', 'qqq'])(
        'reads %j as no language',
        (written) => {
            expect(languageOf(written)).toBeUndefined();
        },
    );
});

describe('the length of a tag', () => {
    // A valid tag: `en` and distinct variants. The first `long` of them have 8 characters, the others 7.
    const tagOf = (variants: number, long = 0): string =>
        [
            'en',
            ...Array.from({ length: variants }, (_, index) => `v${String(index).padStart(index < long ? 7 : 6, '0')}`),
        ].join('-');

    it('reads a tag of 100 characters', () => {
        expect(tagOf(12, 2)).toHaveLength(100);
        expect(languageOf(tagOf(12, 2))).toBe('en');
    });

    // The platform's canonicalization is quadratic in the number of variants, and a page writes its own tag.
    it('names no language for a longer one', () => {
        expect(tagOf(12, 3)).toHaveLength(101);
        expect(languageOf(tagOf(12, 3))).toBeUndefined();
    });
});

describe('decideLanguage', () => {
    it('answers the language with the most text among the confident sentences', () => {
        expect(decide([say('s', 20), say('s', 20), say('e', 30)])).toBe('es');
    });

    it('decides nothing for a page language the detector does not know, before it counts', () => {
        expect(decide([say('s'), say('s')], 'id')).toBeUndefined();
        expect(decide([say('s'), say('s')], 'mul')).toBe('es');
    });

    it('lets three languages lead when one of them has half of the confident text', () => {
        expect(decide([say('s', 40), say('f', 20), say('g', 20)])).toBe('es');
    });

    it('has no leader among three languages when none has half', () => {
        expect(decide([say('s', 30), say('f', 20), say('g', 20)])).toBeUndefined();
        expect(check([say('s', 30), say('f', 20), say('g', 20)], 'it')).toBe('passes');
    });

    it('answers the larger of two leads', () => {
        expect(decide([say('s', 55), say('e', 45)])).toBe('es');
    });

    it.each([
        ['no page', undefined, undefined],
        ['page hi', 'hi', 'hi'],
        ['page en', 'en', undefined],
    ])('keeps one sure English line from deciding a doubted Hindi recipe, %s', (_label, page, expected) => {
        // The whole text opens with the Hindi line, so step 4 reads "hi".
        expect(decide([say('h', 40), say('h', 40), say('e', 30)], page)).toBe(expected);
    });

    it('passes a good doubted Hindi answer with one sure English line', () => {
        expect(check([say('h', 40), say('h', 40), say('e', 30)], 'hi')).toBe('passes');
    });

    it('keeps the leader when the doubted text elsewhere equals the leader’s text, and loses it with one letter more', () => {
        expect(decide([say('e', 30), say('h', 30)])).toBe('en');
        expect(decide([say('e', 30), say('h', 31)])).toBeUndefined();
    });

    it('counts a doubted sentence that reads as the leader for the leader', () => {
        expect(decide([say('i', 20), say('h', 20), say('x', 30)])).toBe('hi');
    });

    it('counts the strongest rival against the leader', () => {
        expect(decide([say('s', 30), say('h', 15), say('e', 20)])).toBeUndefined();
    });

    it('counts the strongest other language as the rival, not all others together', () => {
        expect(decide([say('s', 40), say('f', 20), say('g', 20), say('h', 14)])).toBe('es');
    });

    it('has no leader for a tie with a doubted sentence of a third language', () => {
        expect(decide([say('s', 20), say('e', 20), say('h', 20)])).toBeUndefined();
    });

    it('counts a Chinese letter as two', () => {
        expect(decide([say('中', 6), say('中', 6), say('e', 22)])).toBe('zh');
    });

    it('counts letters and not bytes', () => {
        expect(decide([say('e', 30), say('ж', 20)])).toBe('en');
    });

    it('refuses an English answer of five short steps to a Spanish recipe', () => {
        expect(
            check(
                Array.from({ length: 5 }, () => say('e', 14)),
                'es',
            ),
        ).toBe('wrongLanguage');
    });

    it.each([
        ['the page language when it is one of the tied', 'en', [say('s'), say('e')], 'en'],
        ['the same tie in the other order', 'en', [say('e'), say('s')], 'en'],
        ['the first confident language with another page language', 'fr', [say('s'), say('e')], 'es'],
        ['the first confident language with no page language', undefined, [say('e'), say('s')], 'en'],
        ['the first confident language, the other order', undefined, [say('s'), say('e')], 'es'],
    ])('answers a tie with %s', (_label, page, steps, expected) => {
        expect(decide(steps, page)).toBe(expected);
    });

    it('passes a few sentences of another language, no confident sentence and a tie that holds the language', () => {
        expect(check([say('s', 60), say('e', 20)], 'es')).toBe('passes');
        expect(check([say('h', 40)], 'es')).toBe('passes');
        expect(check([say('e'), say('s')], 'es')).toBe('passes');
    });

    it('refuses a Norwegian recipe answered in Danish, and a Serbian one answered in Croatian', () => {
        expect(check([say('d'), say('d')], 'no')).toBe('wrongLanguage');
        expect(check([say('c'), say('c')], 'sr')).toBe('wrongLanguage');
    });

    it('does not use the page rules of the vote in the answer check', () => {
        expect(check([say('m'), say('m')], 'ms')).toBe('passes');
    });

    it('never reads two steps as one sentence', () => {
        const seen: string[] = [];
        decideLanguage(
            { steps: [say('s'), say('e')], ingredientNames: [], pageLanguage: undefined },
            standIn(MARKS, seen),
        );

        expect(seen.map((text) => text.trim())).toEqual([say('s'), say('e')]);
    });

    it('cuts each step before it joins them, so a number at an end takes no step with it', () => {
        const seen: string[] = [];
        decideLanguage(
            {
                steps: [`${say('s')} 180`, `- 200 g ${say('e')}`],
                ingredientNames: [],
                pageLanguage: undefined,
            },
            standIn(MARKS, seen),
        );

        expect(seen).toHaveLength(2);
    });

    it('counts a margin at the threshold and not one just under it', () => {
        const at = (margin: number): string | undefined =>
            decideLanguage(
                { steps: [say('s')], ingredientNames: [], pageLanguage: undefined },
                standIn({ s: ['es', margin] }),
            );

        expect(at(MIN_MARGIN)).toBe('es');
        expect(at(MIN_MARGIN - 1e-9)).toBeUndefined();
    });

    it.each([
        ['13 Latin letters', 's', 13, undefined],
        ['14 Latin letters', 's', 14, 'es'],
        ['7 Cyrillic letters', 'ж', 7, 'sr'],
        ['5 Chinese letters', '中', 5, 'zh'],
    ])('reads a sentence of at least 14 bytes of letters: %s', (_label, mark, count, expected) => {
        expect(decide([say(mark, count)])).toBe(expected);
    });

    it('answers a decided language that has no language profile', () => {
        const none = makeOutputLanguage('qaa');
        const detector: LanguageDetector = { languages: new Set([none]), read: () => ({ language: none, margin: 1 }) };

        expect(languageProfile(none)).toBeUndefined();
        expect(decideLanguage({ steps: [say('s')], ingredientNames: [], pageLanguage: undefined }, detector)).toBe(
            none,
        );
    });

    it.each([
        ['best guess en gives en', 'en', 'en'],
        ['best guess nl gives not sure', 'nl', undefined],
    ])('uses the page language for a text with no confident sentence: %s', (_label, guess, expected) => {
        const detector = standIn({ M: [guess, SURE] });

        expect(decideLanguage({ steps: ['Mix.', 'Bake.'], ingredientNames: [], pageLanguage: 'en-GB' }, detector)).toBe(
            expected,
        );
    });

    it('answers Malay only when the page says so', () => {
        expect(decide([say('m')])).toBeUndefined();
        expect(decide([say('m')], 'ms')).toBe('ms');
        expect(decide([say('m')], 'en')).toBeUndefined();
    });

    it('answers no Croatian when the page says Serbian', () => {
        expect(decide([say('c')], 'sr-Latn')).toBeUndefined();
        expect(decide([say('c')])).toBe('hr');
        expect(decide([say('ж')], 'sr')).toBe('sr');
    });

    it.each([
        ['no steps', []],
        ['blank steps', ['', '  ']],
        ['no letters', ['180 °C, 20 min']],
    ])('is not sure with %s', (_label, steps) => {
        expect(decide(steps, 'es')).toBeUndefined();
        expect(check(steps, 'es')).toBe('passes');
    });
});

describe('the cuts', () => {
    /** The sentences the detector is given. */
    const readOf = (steps: readonly string[], names: readonly string[] = []): string[] => {
        const seen: string[] = [];
        checkAnswerLanguage({ steps, ingredientNames: names, language: makeOutputLanguage('es') }, standIn({}, seen));

        return seen.map((text) => text.replace(/\s+/gu, ' ').trim());
    };

    it('takes out a name only as a whole word', () => {
        expect(readOf(['Please boil the crisp bread'], ['oil', 'ris'])).toEqual(['Please boil the crisp bread']);
    });

    it('reads a name with signs that mean something in a pattern, and drops empty and blank names', () => {
        expect(readOf(['Add the (sifted) flour* to the bowl'], ['(sifted) flour*', '', '  '])).toEqual([
            'Add the to the bowl',
        ]);
    });

    it('takes the names out before the numbers, so that nothing of a name with a number is left', () => {
        expect(readOf(['Melt the 70% dark chocolate slowly and gently'], ['70% dark chocolate'])).toEqual([
            'Melt the slowly and gently',
        ]);
    });

    it('finds the names by the case rules of the recipe’s language in the answer check', () => {
        const seen: string[] = [];
        checkAnswerLanguage(
            {
                steps: ['ILIK SÜT ekleyin ve karıştırın'],
                ingredientNames: ['ılık süt'],
                language: makeOutputLanguage('tr'),
            },
            standIn({}, seen),
        );

        expect(seen.map((text) => text.trim())).toEqual(['ekleyin ve karıştırın']);
    });

    it('reads nothing when the names take out everything', () => {
        expect(readOf(['Tomato passata tomato passata'], ['tomato passata'])).toEqual([]);
    });

    it('takes a name out of a script without spaces', () => {
        expect(readOf(['塩を加えて混ぜて混ぜる'], ['塩'])).toEqual(['を加えて混ぜて混ぜる']);
    });

    it('takes out a hashtag before the numbers, so that nothing of it is left', () => {
        expect(readOf(['Calentar el aceite #10minutemeals'])).toEqual(['Calentar el aceite']);
    });

    it('takes out only the sign of a hashtag in a script without spaces, and of an at name', () => {
        expect(readOf(['搅拌均匀#美食搅拌均匀'])).toEqual(['搅拌均匀 美食搅拌均匀']);
        expect(readOf(['Calentar el aceite @cocina_es'])).toEqual(['Calentar el aceite']);
    });

    it('takes out a link and keeps the Chinese text after it', () => {
        expect(readOf(['see https://example.com/a搅拌均匀搅拌均匀'])).toEqual(['see 搅拌均匀搅拌均匀']);
    });

    it('takes out a number with its unit symbol and keeps a unit word', () => {
        expect(readOf(['Hornear 20 min y 10 minutos'])).toEqual(['Hornear y minutos']);
    });

    // No clock: the detector is the expensive part, so its reads are counted.
    it('gives the detector each sentence of a long recipe once', () => {
        const steps = Array.from({ length: 2_000 }, () => say('e'));

        expect(readOf(steps)).toEqual(steps);
    });
});
