/** `factCheck`: what written steps lose from their source, and what they add. */
import { describe, expect, expectTypeOf, it } from 'vitest';

import { makeFactsSheet } from '../__fixtures__/makeFactsSheet.js';
import { makeOutputLanguage } from '../__fixtures__/makeOutputLanguage.js';
import { digitTimesOf } from '../digitTimes.js';
import { factCheck, type FactKind } from '../factCheck.js';
import type { AmountFact, FactsSheet, TemperatureFact, TimeFact } from '../factsSheet.js';

const NAMES = ['flour', 'sugar', 'salt'];
const SOURCE = ['Mix 250 g flour and 100 g sugar.', 'Bake at 180 °C for 25 min.'];

const check = (source: readonly string[], result: readonly string[], names: readonly string[] = NAMES) =>
    factCheck(makeFactsSheet(source, names), result, digitTimesOf);

const amount = (stepIndex: number, value: number, unit: string | null, ingredient: string | null, written: string) => ({
    kind: 'amount',
    stepIndex,
    fact: { low: value, high: value, unit, ingredient, written },
});
const heat = (stepIndex: number, degrees: number, scale: 'C' | 'F', written: string) => ({
    kind: 'temperature',
    stepIndex,
    fact: { low: degrees, high: degrees, scale, written },
});
const time = (stepIndex: number, seconds: number, written: string) => ({
    kind: 'time',
    stepIndex,
    fact: { lowSeconds: seconds, highSeconds: seconds, written },
});
const named = (stepIndex: number, name: string) => ({ kind: 'ingredient', stepIndex, fact: name });

const faithful = { kind: 'faithful', stepCountInRange: true };
const differs = (missing: readonly unknown[], added: readonly unknown[]) => ({
    kind: 'differs',
    stepCountInRange: true,
    missing,
    added,
});

const BAKE = 'Bake at 180 °C for 25 min.';
const MIX = 'Mix 250 g flour and 100 g sugar.';

/** The step with one digit outside a link changed, once for each such digit. */
function digitChangesOf(step: string): string[] {
    // A link is matched first, so its digits are left as they are.
    return Array.from(step.matchAll(/https:[^ ,]+|\d/gu)).flatMap((found) => {
        if (found[0].length > 1) {
            return [];
        }

        const digit = found[0] === '9' ? '8' : String(Number(found[0]) + 1);

        return [step.slice(0, found.index) + digit + step.slice(found.index + 1)];
    });
}

describe('factCheck', () => {
    it.each([
        ['one step', ['Combine 100 g sugar with 250 g flour, then 25 min in the oven at 180 °C.']],
        ['three steps', ['Take 250 g flour.', 'Stir in 100 g sugar.', 'Give it 25 min at 180 °C.']],
    ])('passes the same facts in other words, as %s', (_, result) => {
        expect(check(SOURCE, result)).toEqual(faithful);
    });

    it.each([
        ['a changed time', [MIX, 'Bake at 180 °C for 35 min.'], [time(1, 1500, '25 min')], [time(1, 2100, '35 min')]],
        [
            'a changed scale',
            [MIX, 'Bake at 180 °F for 25 min.'],
            [heat(1, 180, 'C', '180 °C')],
            [heat(1, 180, 'F', '180 °F')],
        ],
        [
            'a changed unit',
            ['Mix 250 kg flour and 100 g sugar.', BAKE],
            [amount(0, 250, 'g', 'flour', '250 g')],
            [amount(0, 250, 'kg', 'flour', '250 kg')],
        ],
        ['a lost amount', ['Mix 250 g flour and sugar.', BAKE], [amount(0, 100, 'g', 'sugar', '100 g')], []],
        [
            'a new amount and name',
            [MIX, `${BAKE} Add 5 g salt.`],
            [],
            [amount(1, 5, 'g', 'salt', '5 g'), named(1, 'salt')],
        ],
        [
            'two amounts exchanged',
            ['Mix 100 g flour and 250 g sugar.', BAKE],
            [amount(0, 250, 'g', 'flour', '250 g'), amount(0, 100, 'g', 'sugar', '100 g')],
            [amount(0, 100, 'g', 'flour', '100 g'), amount(0, 250, 'g', 'sugar', '250 g')],
        ],
        ['a new name', [MIX, `${BAKE} Dust with sugar.`], [], [named(1, 'sugar')]],
    ])('names %s', (_, result, missing, added) => {
        expect(check(SOURCE, result)).toEqual(differs(missing, added));
    });

    it('keeps the written words of a lost fact', () => {
        expect(check(['Simmer 1 h 30 min.'], ['Simmer.'])).toEqual(differs([time(0, 5400, '1 h 30 min')], []));
    });

    it.each<[FactKind, string, string]>([
        ['amount', 'Use 2 eggs.', 'Use eggs.'],
        ['temperature', 'Bake at 180 °C.', 'Bake.'],
        ['time', 'Rest 5 min.', 'Rest.'],
        ['ingredient', 'Add flour.', 'Add.'],
    ])('reports a lone %s in each direction', (kind, withFact, without) => {
        const placed: unknown = expect.objectContaining({ kind, stepIndex: 0 });

        expect(check([withFact], [without])).toEqual(differs([placed], []));
        expect(check([without], [withFact])).toEqual(differs([], [placed]));
    });

    it('counts how often a fact stands, and names the last places', () => {
        const twice = ['Bake 25 min.', 'Rest 25 min.'];
        const once = ['Bake 25 min.', 'Rest.'];

        expect(check(twice, once)).toEqual(differs([time(1, 1500, '25 min')], []));
        expect(check(once, twice)).toEqual(differs([], [time(1, 1500, '25 min')]));
        expect(check(['Add 100 g.', 'Add 100 g.'], ['Add 200 g.'])).toEqual(
            differs(
                [amount(0, 100, 'g', null, '100 g'), amount(1, 100, 'g', null, '100 g')],
                [amount(0, 200, 'g', null, '200 g')],
            ),
        );
    });

    it('names the step of the last place, which can be the honest line', () => {
        const source = ['Chop the onions.', 'Bake the cake for 25 min.'];
        const result = ['Chop the onions for 25 min.', 'Bake the cake for 25 min.'];

        expect(check(source, result)).toEqual(differs([], [time(1, 1500, '25 min')]));
    });

    it('lists by step, then amount, temperature, time and name, the same way each time', () => {
        const source = ['Rest 5 min at 20 °C with 2 g salt.', 'Bake 10 min with 3 g sugar.'];
        const lost = differs(
            [
                amount(0, 2, 'g', 'salt', '2 g'),
                heat(0, 20, 'C', '20 °C'),
                time(0, 300, '5 min'),
                named(0, 'salt'),
                amount(1, 3, 'g', 'sugar', '3 g'),
                time(1, 600, '10 min'),
                named(1, 'sugar'),
            ],
            [],
        );

        expect(check(source, ['Rest.', 'Bake.'])).toEqual(lost);
        expect(check(source, ['Rest.', 'Bake.'])).toEqual(lost);
    });

    it.each([
        ['½ cup', '1/2 cup'],
        ['90 min', '1 h 30 min'],
        ['1.1 h', '1 h 6 min'],
        ['2-3 eggs', '2–3 eggs'],
        ['1.0 kg', '1 kg'],
    ])('holds %s equal to %s', (source, result) => {
        expect(check([source], [result])).toEqual(faithful);
    });

    it.each([
        ['1 kg', '1000 g'],
        ['1.000 g', '1000 g'],
        ['5–10 min', '10 min'],
        ['180°', '180 °C'],
        ['250 g flour', 'flour, 250 g'],
        ['2–3 eggs', '1–3 eggs'],
        ['2–3 eggs', '2–4 eggs'],
        ['180–200 °C', '170–200 °C'],
        ['180–200 °C', '180–210 °C'],
        ['1.000 g', '1.500 g'],
        ['1.2 s', '1.4 s'],
        ['Dust with sugar.', 'Dust with salt.'],
        ['1.25 s', '1.3 s'],
        // Known limits: an honest rewrite in these words is refused.
        ['2–3 eggs', '2 or 3 eggs'],
        ['180–200 °C', '180 °C–200 °C'],
        ['25 min', '25 minutes'],
    ])('holds %s apart from %s', (source, result) => {
        expect(check([source], [result]).kind).toBe('differs');
    });

    it.each([
        ['a unit word', ['Beat 25 minutes.'], ['Beat 25 seconds.']],
        ['a name that is not on the list', ['Stir.'], ['Add cinnamon.']],
        ['two times that change places', ['Fry 20 min.', 'Simmer 5 min.'], ['Fry 5 min.', 'Simmer 20 min.']],
        [
            'two temperatures that change places',
            ['Fry at 230 °C.', 'Bake at 180 °C.'],
            ['Fry at 180 °C.', 'Bake at 230 °C.'],
        ],
        ['a bare C for a bare F', ['Bake at 180c.'], ['Bake at 180f.']],
        ['a small C for a small F', ['Heat to 40 C.'], ['Heat to 40 F.']],
    ])('does not see %s (a known limit)', (_, source, result) => {
        expect(check(source, result)).toEqual(faithful);
    });

    it.each([
        [1, [1, 3], [0, 4]],
        [4, [2, 9], [1, 10]],
        [5, [3, 11], [2, 12]],
    ])('allows a result from half to twice and one of %i source steps', (count, inside, outside) => {
        const steps = (length: number): string[] => Array.from({ length }, () => 'Stir.');
        const answers = (lengths: readonly number[]) => lengths.map((length) => check(steps(count), steps(length)));

        expect(answers(inside)).toEqual(inside.map(() => faithful));
        expect(answers(outside)).toEqual(outside.map(() => ({ kind: 'faithful', stepCountInRange: false })));
    });

    it('counts a source step that holds no fact', () => {
        const source = ['Rest 5 min.', 'Serve.', 'Enjoy!'];

        expect(check(source, ['Rest 5 min.', 'Serve.']).stepCountInRange).toBe(true);
        expect(check(source, ['Rest 5 min.']).stepCountInRange).toBe(false);
    });

    it('reports a lost fact and a count out of range together', () => {
        expect(check(['Rest 5 min.', 'Serve.', 'Enjoy!'], ['Rest.'])).toEqual({
            kind: 'differs',
            stepCountInRange: false,
            missing: [time(0, 300, '5 min')],
            added: [],
        });
    });

    it('refuses a name that a merge says once less', () => {
        const result = check(['Beat the eggs.', 'Add the eggs.'], ['Beat the eggs and add them.'], ['eggs']);

        expect(result).toEqual(differs([named(1, 'eggs')], []));
    });

    it('reads the result with the time reader it is given', () => {
        const source = makeFactsSheet(['Rest 5 min.']);

        expect(factCheck(source, ['Rest 5 min.'], () => []).kind).toBe('differs');
    });

    it("reads the result in the sheet's own language", () => {
        const source = makeFactsSheet(['Isırgan ekle.'], ['ısırgan'], 'tr');

        expect(factCheck(source, ['Isırgan ekle.'], digitTimesOf)).toEqual(faithful);
        expect(source.steps.at(0)?.ingredients).toEqual(['ısırgan']);
    });

    // When this fails, the sheet holds something new: compare it in `keyOf` and list it in `placedFacts`.
    it('knows every key of the sheet', () => {
        expectTypeOf<keyof FactsSheet['steps'][number]>().toEqualTypeOf<
            'amounts' | 'temperatures' | 'times' | 'ingredients'
        >();
        expectTypeOf<keyof AmountFact>().toEqualTypeOf<'low' | 'high' | 'unit' | 'ingredient' | 'written'>();
        expectTypeOf<keyof TemperatureFact>().toEqualTypeOf<'low' | 'high' | 'scale' | 'written'>();
        expectTypeOf<keyof TimeFact>().toEqualTypeOf<'lowSeconds' | 'highSeconds' | 'written'>();
    });

    it('refuses a sheet with no step', () => {
        expect(() => check([], ['Stir.'])).toThrow(new RangeError('a facts sheet with no step has nothing to check'));
    });

    it('compares values and not the order of the fields of a sheet that was stored', () => {
        const source: FactsSheet = {
            language: makeOutputLanguage('en'),
            ingredientNames: ['flour'],
            steps: [
                {
                    ingredients: ['flour'],
                    times: [
                        { written: '1.1 h', highSeconds: 3960.0000000000005, lowSeconds: 3960.0000000000005 },
                        { written: '4.1 min', highSeconds: 245.99999999999997, lowSeconds: 245.99999999999997 },
                    ],
                    temperatures: [{ written: '180°', scale: null, high: 180, low: 180 }],
                    amounts: [
                        { written: 'x', ingredient: 'flour', unit: 'g', high: 250, low: 250 },
                        { written: 'x', ingredient: null, unit: null, high: 3, low: 2 },
                        {
                            written: 'x',
                            ingredient: null,
                            unit: 'g',
                            high: { asWritten: '1.000' },
                            low: { asWritten: '1.000' },
                        },
                    ],
                },
            ],
        };
        const result = ['250 g flour, 2–3 eggs, 1.000 g, 180°, 66 min, 246 s.'];

        expect(factCheck(source, result, digitTimesOf)).toEqual(faithful);
    });

    it('reads the result with the names of the sheet as they were given', () => {
        const names = ['ｆlour', 'cre\u0300me'];

        expect(check(['Add ｆlour.'], ['Add flour and crème.'], names)).toEqual(differs([], [named(0, 'cre\u0300me')]));
    });

    // Invented steps. Each ends with a full stop, so that joined steps keep their times and ties apart.
    const recipes: readonly [string, readonly string[], readonly string[]][] = [
        [
            'en',
            ['flour', 'sugar', 'eggs'],
            [
                'Heat the oven to 180 °C.',
                'Whisk 250 g flour with 100 g sugar.',
                'Beat in 2 eggs.',
                'Rest for 1 h 30 min.',
                'Roll to 5 mm and cut 12 rounds.',
                'Bake for 10–12 min, as in https://example.com/rounds9 shows, then cool.',
            ],
        ],
        [
            'de',
            ['Mehl', 'Milch'],
            [
                'Den Ofen auf 200 °C heizen.',
                '300 g Mehl in eine Schüssel geben.',
                '1/2 l Milch zugießen.',
                'Den Teig 45 min ruhen lassen.',
                'In 8 Stücke teilen.',
                'Jedes Stück 1,5 min je Seite backen.',
            ],
        ],
        [
            'es',
            ['arroz', 'caldo'],
            [
                'Rehogar 400 g de arroz 3 min.',
                'Verter 1 l de caldo caliente.',
                'Cocer 18 min a fuego medio.',
                'Añadir 150 ml de caldo si falta.',
                'Dejar reposar 5 min.',
                'Repartir en 4 platos.',
            ],
        ],
        [
            'fr',
            ['beurre', 'crème'],
            [
                'Faire fondre 40 g de beurre.',
                'Ajouter 20 cl de crème.',
                'Laisser réduire 7 min.',
                'Verser dans 6 ramequins.',
                'Cuire 35 min à 150 °C.',
                'Réfrigérer 2 h avant de servir.',
            ],
        ],
        [
            'ja',
            ['塩', '水'],
            [
                '水 600 ml を沸かす。',
                '塩 5 g を加える。',
                '麺を 3 min ゆでる。',
                '170 °C の油で 4 min 揚げる。',
                '2〜3 枚に切る。',
                '器に 2 杯分を盛る。',
            ],
        ],
    ];

    const joinedInPairs = (steps: readonly string[]): string[] =>
        steps.flatMap((_, index) => (index % 2 === 0 ? [steps.slice(index, index + 2).join(' ')] : []));

    it.each(recipes)(
        'passes a recipe against itself (%s): as it is, joined and in another order',
        (tag, names, steps) => {
            const source = makeFactsSheet(steps, names, tag);

            for (const result of [steps, joinedInPairs(steps), [...steps].reverse()]) {
                expect(factCheck(source, result, digitTimesOf)).toEqual(faithful);
            }
        },
    );

    it('refuses the recipe with any one digit outside a link changed', () => {
        let changes = 0;

        for (const [tag, names, steps] of recipes) {
            const source = makeFactsSheet(steps, names, tag);

            steps.forEach((step, stepIndex) => {
                for (const changed of digitChangesOf(step)) {
                    const result = steps.map((other, index) => (index === stepIndex ? changed : other));

                    expect(factCheck(source, result, digitTimesOf).kind, changed).toBe('differs');
                    changes += 1;
                }
            });
        }

        expect(changes).toBe(69);
    });
});
