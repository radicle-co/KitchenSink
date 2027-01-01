import { describe, expect, it } from 'vitest';

import { buildPack, type PackItem } from '../readingPack.js';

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
