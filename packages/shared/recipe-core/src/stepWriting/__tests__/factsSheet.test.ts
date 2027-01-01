/** `buildFactsSheet`: the facts of each step of a recipe. */
import { describe, expect, it } from 'vitest';

import { makeFactsSheet as sheetOf } from '../__fixtures__/makeFactsSheet.js';
import { makeOutputLanguage } from '../__fixtures__/makeOutputLanguage.js';
import { digitTimesOf, type DigitTime } from '../digitTimes.js';
import { buildFactsSheet, stepReader } from '../factsSheet.js';

type FactName = 'amounts' | 'temperatures' | 'times' | 'ingredients';

/** The values of one step, without the text each came from. */
const factsOf = (step: string, names: readonly string[] = []): Record<FactName, unknown> => {
    const facts = sheetOf([step], names).steps.at(0);

    return {
        amounts: facts?.amounts.map((amount) => [amount.low, amount.high, amount.unit, amount.ingredient]),
        temperatures: facts?.temperatures.map((heat) => [heat.low, heat.high, heat.scale]),
        times: facts?.times.map((time) => [time.lowSeconds, time.highSeconds]),
        ingredients: facts?.ingredients,
    };
};

const facts = (given: Partial<Record<FactName, unknown[]>>): Record<FactName, unknown> => ({
    amounts: [],
    temperatures: [],
    times: [],
    ingredients: [],
    ...given,
});

const bake = facts({ temperatures: [[180, 180, 'C']], times: [[1500, 1500]] });

describe('buildFactsSheet', () => {
    it.each(['Bake at 180 °C for 25 min', 'Hornear a 180 °C durante 25 min', '180 °C で 25 min 焼く'])(
        'gives one temperature and one time for %s',
        (step) => {
            expect(factsOf(step)).toEqual(bake);
        },
    );

    it.each(['25 minutes', '25 minutos', '25分', '２５分', '25 seconds'])(
        'reads no unit word: %s is a number and no time',
        (step) => {
            expect(factsOf(step)).toEqual(facts({ amounts: [[25, 25, null, null]] }));
        },
    );

    it('reads no number and no time in words', () => {
        expect(factsOf('Cook for ten minutes')).toEqual(facts({}));
    });

    it('reads two times, and a range only over a dash', () => {
        expect(factsOf('Simmer 10 min, rest 5–10 min')).toEqual(
            facts({
                times: [
                    [600, 600],
                    [300, 600],
                ],
            }),
        );
        expect(factsOf('rest 5 to 10 min')).toEqual(facts({ amounts: [[5, 5, null, null]], times: [[600, 600]] }));
    });

    it('keeps the scale of each temperature, and none for a bare degree sign', () => {
        expect(factsOf('0 °C, 0–5 °F, 180°')).toEqual(
            facts({
                temperatures: [
                    [{ asWritten: '0' }, { asWritten: '0' }, 'C'],
                    [{ asWritten: '0' }, 5, 'F'],
                    [180, 180, null],
                ],
            }),
        );
    });

    it.each([
        ['250 g flour', [[250, 250, 'g', 'flour']]],
        ['250 g of flour', [[250, 250, 'g', 'flour']]],
        ['250 g of the flour', [[250, 250, 'g', 'flour']]],
        ['250g flour', [[250, 250, 'g', 'flour']]],
        ['2 eggs', [[2, 2, null, 'eggs']]],
        ['250 g peanut butter', [[250, 250, 'g', null]]],
        ['2 cups flour', [[2, 2, null, null]]],
        ['1 1/2 cups', [[1.5, 1.5, null, null]]],
        ['½ cup', [[0.5, 0.5, null, null]]],
    ])('ties an amount to the name straight after it: %s', (step, amounts) => {
        const names = ['flour', 'eggs', 'butter'];

        expect(factsOf(step, names).amounts).toEqual(amounts);
    });

    it.each([
        ['水500ml塩5g', [null, null]],
        ['水 500ml 塩 5g', [null, null]],
        ['しょうゆ大さじ2 塩小さじ1', [null, null]],
        ['水を500ml 塩を5g', [null, null]],
        ['しょうゆ大さじ 2 塩', [null]],
        ['250 g of the\nflour', [null]],
        ['酒大さじ1砂糖小さじ2を加える', [null, null]],
        ['面粉约100g 盐5g', [null, null]],
        ['塩 100g面粉200g糖', [null, null]],
        ['加盐后加入100g面粉', [null]],
        ['100g面粉 200g糖', ['面粉', '糖']],
        ['250 g flour 100 g sugar', ['flour', 'sugar']],
        ['加入100g面粉', ['面粉']],
        ['Mix the flour, 250 g butter', ['butter']],
        ['塩\n100g 面粉', ['面粉']],
        ['Serves 4\neggs', [null]],
        ['100 g\nflour', [null]],
        ['250 g of\nflour', [null]],
    ])('ties an amount to the name after it, unless a name before it is its own: %j', (step, ties) => {
        const names = ['塩', '酒', '砂糖', '水', 'しょうゆ', '面粉', '糖', '盐', 'flour', 'sugar', 'butter', 'eggs'];
        const amounts = sheetOf([step], names).steps.at(0)?.amounts;

        expect(amounts?.map((amount) => amount.ingredient)).toEqual(ties);
    });

    it('ties nothing and refuses nothing for a step with several amounts', () => {
        expect(factsOf('250 g de harina y 100 g de azúcar', ['harina', 'azúcar'])).toEqual(
            facts({
                amounts: [
                    [250, 250, 'g', null],
                    [100, 100, 'g', null],
                ],
                ingredients: ['harina', 'azúcar'],
            }),
        );
    });

    it('keeps a number with two readings as written, and reads the others', () => {
        expect(factsOf('1.000 g, 1,5 kg, 0.125 l, 0,125 l')).toEqual(
            facts({
                amounts: [
                    [{ asWritten: '1.000' }, { asWritten: '1.000' }, 'g', null],
                    [1.5, 1.5, 'kg', null],
                    [0.125, 0.125, 'l', null],
                    [0.125, 0.125, 'l', null],
                ],
            }),
        );
    });

    it('puts a time of an unreadable number on the sheet as an amount', () => {
        expect(factsOf('1.500 min')).toEqual(
            facts({ amounts: [[{ asWritten: '1.500' }, { asWritten: '1.500' }, 'min', null]] }),
        );
    });

    it('keeps one entry for each step, an empty one too', () => {
        const sheet = sheetOf(['Use 2 eggs and a 20 x 30 cm tin', 'Enjoy!', 'Bake 25 min.'], ['eggs']);

        expect(sheet.steps.map((step) => step.amounts.map((amount) => amount.low))).toEqual([[2, 20, 30], [], []]);
        expect(sheet.steps[1]).toEqual({ amounts: [], temperatures: [], times: [], ingredients: [] });
    });

    it('keeps the language and the names as they were given', () => {
        const sheet = sheetOf(['Sal.'], ['Sal\u200b'], 'es');

        expect([sheet.language, sheet.ingredientNames]).toEqual(['es', ['Sal\u200b']]);
    });

    it('keeps the piece of the step that each fact came from', () => {
        const step = sheetOf(['Bake at 180 °C for 1 h 30 min with 2-3 eggs']).steps.at(0);

        expect([step?.temperatures.at(0)?.written, step?.times.at(0)?.written, step?.amounts.at(0)?.written]).toEqual([
            '180 °C',
            '1 h 30 min',
            '2-3',
        ]);
    });

    it('takes a time reader', () => {
        const none = buildFactsSheet(
            { language: makeOutputLanguage('en'), ingredientNames: [], steps: ['25 min'] },
            () => [],
        );

        expect(none.steps.at(0)?.times).toEqual([]);
        expect(none.steps.at(0)?.amounts.map((amount) => amount.unit)).toEqual(['min']);
    });

    it.each([
        ['a link', 'See https://example.com/2024/05/12-butter-cake for photos. Bake 25 min.'],
        ['a link with k and s', 'See https://example.com/cookies/2024/05/12-butter. Bake 25 min.'],
    ])('reads nothing inside %s', (_label, step) => {
        expect(factsOf(step, ['butter'])).toEqual(facts({ times: [[1500, 1500]] }));
    });

    it('keeps what follows a link that a kana text touches', () => {
        expect(factsOf('https://example.com/12を見て25 min')).toEqual(facts({ times: [[1500, 1500]] }));
    });

    it.each([
        ['Bake 25.In a bowl mix 2 eggs', [25, 2]],
        ['Flour//250 g', [250]],
        ['2 cups//500 ml', [2, 500]],
        ['Flour//2.5 kg', [2.5]],
    ])('loses no number of %s', (step, numbers) => {
        const amounts = sheetOf([step])
            .steps.at(0)
            ?.amounts.map((amount) => amount.low);

        expect(amounts).toEqual(numbers);
    });

    const same = (one: string, two: string): boolean => JSON.stringify(factsOf(one)) === JSON.stringify(factsOf(two));

    it.each([
        ['180˚C', '180 °C', '180˚F'],
        ['180⁰C', '180 °C', '180⁰F'],
        ['１００ｇ', '100g', '１００ｍｌ'],
        ['70％', '70%', '70'],
        ['180 °\u0421', '180 °C', '180 °F'],
        ['0 °C', '0°C', '0 °F'],
        ['2\u200b5 min', '25 min', '2 5 min'],
        ['200\u3396', '200ml', '200\u338f'],
        ['180°\u00a0C', '180 °C', '180°'],
        ['180°\u00a0C', '180° C', '180°\nC'],
    ])('reads %s as %s and not as %s', (one, equal, other) => {
        expect([same(one, equal), same(one, other)]).toEqual([true, false]);
    });

    it.each([
        ['20/30 min', '10/15 min'],
        ['2/4 cup', '1/2 cup'],
        ['1½ cups', '11⁄2 cups'],
    ])('tells %s from %s', (one, other) => {
        expect(same(one, other)).toBe(false);
    });

    // No clock: the reads of the times are counted, so a scan of all times for each amount fails on any machine.
    it('reads each time of a long step a few times, not once for each amount', () => {
        let reads = 0;
        const counted = (text: string): readonly DigitTime[] =>
            new Proxy(digitTimesOf(text), {
                get(target, key, receiver): unknown {
                    if (typeof key === 'string' && /^\d+$/u.test(key)) {
                        reads += 1;
                    }

                    const value: unknown = Reflect.get(target, key, receiver);

                    return value;
                },
            });
        const step = '1 g flour 2 min '.repeat(2_000);
        const sheet = buildFactsSheet(
            { language: makeOutputLanguage('en'), ingredientNames: ['flour'], steps: [step] },
            counted,
        );

        expect([sheet.steps.at(0)?.amounts.length, sheet.steps.at(0)?.times.length]).toEqual([2_000, 2_000]);
        expect(reads).toBeLessThanOrEqual(4 * 4_000);
        // A list that nobody reads would pass the line above.
        expect(reads).toBeGreaterThanOrEqual(2_000);
    });

    it('puts no scale on a bare degree sign before a Cyrillic word', () => {
        expect(factsOf('180° Смешать')).toEqual(facts({ temperatures: [[180, 180, null]] }));
    });

    it('takes each written piece from the reading copy', () => {
        const step = sheetOf(['See http://example.com/a/very/long/link then bake ２５ min']).steps.at(0);

        expect(step?.times.at(0)?.written).toBe('25 min');
    });

    it('lists a name as often as the step has it', () => {
        const sheet = sheetOf(['Melt the butter, then brush with butter.'], ['butter']);

        expect(sheet.steps.at(0)?.ingredients).toEqual(['butter', 'butter']);
    });

    it('reads the gap after a name once, however many amounts follow it', () => {
        const step = `塩${'分'.repeat(50_000)}${'1 '.repeat(20_000)}`;
        const start = performance.now();
        const sheet = sheetOf([step], ['塩']);

        expect(performance.now() - start).toBeLessThan(5_000);
        expect(sheet.steps.at(0)?.amounts).toHaveLength(20_000);
    }, 30_000);

    // Known limits, pinned: a unit word is not read, and a C or F without a degree sign under 50 is no unit.
    it.each([
        ['25 minutes', '25 seconds'],
        ['-18C', '-18F'],
    ])('gives %s and %s the same facts', (one, other) => {
        expect(same(one, other)).toBe(true);
    });
});

describe('stepReader', () => {
    it('says where in the reading copy each fact stands, and reads no number of a time a second time', () => {
        const read = stepReader({ language: makeOutputLanguage('en'), ingredientNames: ['eggs'] }, digitTimesOf);
        const { copy, facts: found } = read('Boil 2\u00a0eggs for 1 h 30 min at 180 °C.');

        expect(found.map(({ kind, at, length }) => [kind, copy.slice(at, at + length)])).toStrictEqual([
            ['amount', '2'],
            ['temperature', '180 °C'],
            ['time', '1 h 30 min'],
            ['ingredient', 'eggs'],
        ]);
    });

    it('gives the sheet every fact it read, of every kind', () => {
        const step = 'Boil 2 eggs and 3 l of water for 1 h 30 min at 180 °C, then 5 min.';
        const source = { language: makeOutputLanguage('en'), ingredientNames: ['eggs', 'water'] };
        const read = stepReader(source, digitTimesOf)(step).facts;
        const sheet = buildFactsSheet({ ...source, steps: [step] }, digitTimesOf).steps.at(0);
        const kept = [sheet?.amounts, sheet?.temperatures, sheet?.times, sheet?.ingredients].reduce(
            (count, facts) => count + (facts?.length ?? 0),
            0,
        );

        expect(new Set(read.map((hit) => hit.kind)).size).toBe(4);
        expect(kept).toBe(read.length);
    });
});
