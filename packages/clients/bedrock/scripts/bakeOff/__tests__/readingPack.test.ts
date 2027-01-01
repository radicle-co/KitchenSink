import { describe, expect, it } from 'vitest';

import { buildComparisonPack, buildPack, type PackItem } from '../readingPack.js';

const item = (recipeId: string, over: Partial<PackItem> = {}): PackItem => ({
    recipeId,
    model: 'm1',
    steps: [`version of ${recipeId}`],
    planted: null,
    attempt: 1,
    ...over,
});
const sourceOf = (id: string) => ({ title: `title ${id}`, ingredients: ['1 egg'], steps: [`source of ${id}`] });
/** Always the last choice, so the shuffle turns the list round. */
const last = (bound: number) => bound - 1;

describe('buildPack', () => {
    it('gives the reader a label, the source and the version, and nothing else', () => {
        const { pack } = buildPack([item('e001', { planted: 'lost' })], sourceOf, last, 'abcdef');

        expect(pack).toStrictEqual([{ label: 'abcdef-001', source: sourceOf('e001'), version: ['version of e001'] }]);
    });

    it('keeps what stands behind each label apart, in a random order', () => {
        const { pack, key } = buildPack(
            [item('e001'), item('e002'), item('e003', { planted: 'lost' })],
            sourceOf,
            last,
            'abcdef',
        );

        expect(pack.map(({ version }) => version[0])).toStrictEqual([
            'version of e003',
            'version of e002',
            'version of e001',
        ]);
        expect(key).toStrictEqual([
            { label: 'abcdef-001', recipeId: 'e003', model: 'm1', attempt: 1, planted: 'lost' },
            { label: 'abcdef-002', recipeId: 'e002', model: 'm1', attempt: 1, planted: null },
            { label: 'abcdef-003', recipeId: 'e001', model: 'm1', attempt: 1, planted: null },
        ]);
    });

    it('refuses a planted recipe that also stands among the others', () => {
        expect(() =>
            buildPack([item('e001'), item('e001', { model: 'm2', planted: 'lost' })], sourceOf, last, 'abcdef'),
        ).toThrow('e001 is planted and stands among the others too');
    });

    it('takes a planted recipe once for each model', () => {
        const plants = [item('e001', { planted: 'lost' }), item('e001', { model: 'm2', planted: 'added' })];

        expect(buildPack(plants, sourceOf, last, 'abcdef').pack).toHaveLength(2);
    });

    it('refuses an empty pack', () => {
        expect(() => buildPack([], sourceOf, last, 'abcdef')).toThrow('nothing to read');
    });
});

describe('buildComparisonPack', () => {
    const source = { ...sourceOf('e001'), servings: '4', times: '20 min' };
    const dice =
        (...values: number[]) =>
        () =>
            values.shift() ?? 0;

    it('puts our text on the side that the dice name, and says nowhere which it is', () => {
        const items = [item('e001'), item('e002', { planted: 'harder' })];
        // Two throws shuffle, then one throw for the side of each line.
        const { pack, key } = buildComparisonPack(items, () => source, dice(0, 0, 0, 1), 'abcdef');
        const { steps, ...shown } = source;

        expect(pack).toStrictEqual([
            { label: 'abcdef-001', ...shown, A: ['version of e001'], B: steps },
            { label: 'abcdef-002', ...shown, A: steps, B: ['version of e002'] },
        ]);
        expect(key).toStrictEqual([
            { label: 'abcdef-001', recipeId: 'e001', model: 'm1', attempt: 1, planted: null, ours: 'A' },
            { label: 'abcdef-002', recipeId: 'e002', model: 'm1', attempt: 1, planted: 'harder', ours: 'B' },
        ]);
    });

    it('refuses a recipe that stands twice, also when both are planted', () => {
        const twice = [item('e001', { planted: 'harder' }), item('e001', { model: 'm2', planted: 'reworded' })];

        expect(() => buildComparisonPack(twice, sourceOf, last, 'abcdef')).toThrow(
            'e001 stands twice in one comparison',
        );
    });

    it('gives both lists the same form, so that the form names neither', () => {
        const steps = ['  Stir it. ', ' \n ', 'Boil\nthe   water.'];
        const clean = ['Stir it.', 'Boil the water.'];
        const { pack } = buildComparisonPack(
            [item('e001', { steps })],
            () => ({ ...source, steps }),
            dice(0),
            'abcdef',
        );

        expect(pack.at(0)).toMatchObject({ A: clean, B: clean });
    });

    it('refuses a planted recipe that also stands among the others', () => {
        expect(() =>
            buildComparisonPack([item('e001'), item('e001', { planted: 'harder' })], sourceOf, last, 'abcdef'),
        ).toThrow('e001 is planted and stands among the others too');
    });
});
