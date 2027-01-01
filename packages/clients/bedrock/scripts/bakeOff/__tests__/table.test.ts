import { describe, expect, it } from 'vitest';

import { runHasher } from '../limits.js';
import { copiesOf, everyNthChanged, lengthLimitsOf, pickPairs, reportOf, tableOf, type PairSource } from '../table.js';

const SOURCE = [
    'Pour the water into a large pot and set it on the stove over high heat until it boils hard.',
    'Add the salt and stir it with a long wooden spoon until the salt is gone from the bottom.',
    'Lower the heat and let it simmer gently without a lid while you get the rest of the food ready.',
];
const HONEST = [
    'Fill a big saucepan. Bring it to a boil.',
    'Season, then mix well.',
    'Reduce to a low bubble and wait a while.',
];
const hasher = runHasher();

describe('everyNthChanged', () => {
    it('counts over the whole recipe, so a short step is changed too', () => {
        const steps = ['one two three four', 'five six seven eight', 'nine ten eleven twelve'];

        expect(everyNthChanged(steps, 10)).toEqual([
            'one two three four',
            'five six seven eight',
            'nine zzqx eleven twelve',
        ]);
    });
});

describe('copiesOf', () => {
    it('puts a copied half and a copied step inside an honest answer, and changes every n-th word from 3 to 12', () => {
        const copies = copiesOf(SOURCE, HONEST);
        const of = (kind: string) => copies.filter((copy) => copy.kind === kind);

        expect(of('whole')).toEqual([{ kind: 'whole', steps: SOURCE }]);
        expect(of('numbered').at(0)?.steps.at(0)).toBe(`1. ${SOURCE.at(0) ?? ''}`);
        expect(of('half').at(0)?.steps).toEqual([SOURCE.at(0), SOURCE.at(1), HONEST.at(2)]);
        expect(of('step').at(0)?.steps).toEqual([...HONEST, SOURCE.at(1)]);
        expect(of('wholeChanged').map((copy) => copy.nth)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
        expect(of('stepChanged')).toHaveLength(10);
    });
});

const sources: PairSource[] = [{ id: 'a', source: SOURCE, honest: [HONEST], synonyms: [] }];

describe('tableOf', () => {
    it('finds the whole copy and refuses no honest rewrite at a limit of 0', () => {
        const row = tableOf(sources, hasher).find((entry) => entry.size === 5 && entry.whole === 0 && entry.step === 0);

        expect(row).toMatchObject({ honestRefused: 0, honestJudged: 1, wholeCopiesMissed: 0, stepCopies: 1 });
        expect(row?.stepsFound).toBe(1);
    });

    it('counts a copy that no limit refuses as missed', () => {
        const row = tableOf(sources, hasher).find((entry) => entry.size === 5 && entry.whole === 1 && entry.step === 1);

        expect(row).toMatchObject({ wholeCopiesMissed: 1, stepsFound: 0, honestRefused: 0 });
    });

    it('leaves a pair without a number out of the rate', () => {
        const short = tableOf([{ id: 'b', source: SOURCE, honest: [['Mix.']], synonyms: [] }], hasher).at(0);

        expect(short?.honestJudged).toBe(0);
    });
});

describe('lengthLimitsOf', () => {
    it('takes the smallest and the largest ratio, when a halved and a doubled source fall outside', () => {
        const found = lengthLimitsOf(
            [
                { sentences: 0.9, characters: 0.8 },
                { sentences: 1.5, characters: 1.2 },
            ],
            [
                { sentences: 0.5, characters: 0.5 },
                { sentences: 2, characters: 2 },
            ],
        );

        expect(found).toEqual({ sentences: { least: 0.9, most: 1.5 }, characters: { least: 0.8, most: 1.2 } });
    });

    it('leaves out a limit that a halved or a doubled text would pass', () => {
        const found = lengthLimitsOf(
            [
                { sentences: 0.4, characters: 0.8 },
                { sentences: 1.5, characters: 1.2 },
            ],
            [{ sentences: 0.5, characters: 1.2 }],
        );

        expect(found).toEqual({});
    });

    it('finds no limit without an honest number', () => {
        expect(lengthLimitsOf([], [])).toEqual({});
    });
});

describe('pickPairs', () => {
    const pair = (model: string, index: number) => ({ model, index, measure: index / 100 });
    const many = [
        ...Array.from({ length: 100 }, (_, index) => pair('a', index + 1)),
        ...Array.from({ length: 10 }, (_, index) => pair('b', index + 1)),
    ];

    it('takes 60, spread over the models and over the measure', () => {
        const picked = pickPairs(many, 60);

        expect(picked).toHaveLength(60);
        expect(picked.filter((entry) => entry.model === 'b')).toHaveLength(10);
        const ofA = picked.filter((entry) => entry.model === 'a').map((entry) => entry.index);

        expect(ofA.at(0)).toBe(1);
        expect(ofA.at(-1)).toBe(100);
    });

    it('takes all when there are fewer', () => {
        expect(pickPairs(many.slice(0, 3), 60)).toHaveLength(3);
    });
});

describe('the report of the chosen limits', () => {
    const hasher = runHasher();
    const source = ['Bake the big round cake for forty minutes until it turns golden brown on top.'];
    const sources = [{ id: 'e001', source, honest: [['Bake for forty minutes until it turns golden.']], synonyms: [] }];
    const report = reportOf(
        sources,
        {
            size: 5,
            whole: 0,
            step: 0,
            honestRefused: 0,
            honestJudged: 0,
            wholeCopiesMissed: 0,
            stepsFound: 0,
            stepCopies: 0,
        },
        hasher,
    );

    it('counts the copies by kind and names where a changed copy starts to pass', () => {
        expect(report.refused.whole).toEqual({ refused: 1, of: 1 });
        expect(report.blindFrom).toBe(3);
    });

    it('gives the highest honest step with its count, and the short steps apart', () => {
        expect(report.honestStep.shared).toBeGreaterThan(0);
        expect(report.honestShortStep).toEqual(report.honestStep);
    });
});
