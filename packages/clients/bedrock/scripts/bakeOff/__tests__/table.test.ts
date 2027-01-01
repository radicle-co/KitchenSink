import { describe, expect, it } from 'vitest';

import { runHasher } from '../limits.js';
import {
    copiesOf,
    everyNthChanged,
    languageRates,
    lengthLimitsOf,
    pickPairs,
    reportOf,
    tableOf,
    type PairSource,
    weigh,
} from '../table.js';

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
const once = (...texts: readonly (readonly string[])[]) => texts.map((steps) => ({ steps, weight: 1 }));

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

const sources: PairSource[] = [{ id: 'a', source: SOURCE, honest: once(HONEST), synonyms: [] }];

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
        const short = tableOf([{ id: 'b', source: SOURCE, honest: once(['Mix.']), synonyms: [] }], hasher).at(0);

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
    const sources = [
        { id: 'e001', source, honest: once(['Bake for forty minutes until it turns golden.']), synonyms: [] },
    ];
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

    it('counts the copies by kind and names up to where a changed copy passes', () => {
        expect(report.refused.whole).toEqual({ refused: 1, of: 1 });
        expect(report.blindUpTo).toBe(5);
    });

    it('gives the highest honest step with its count, and the short steps apart', () => {
        expect(report.honestStep.shared).toBeGreaterThan(0);
        expect(report.honestShortStep).toEqual(report.honestStep);
    });
});

const words = (count: number): string =>
    Array.from({ length: count }, (_, index) => `word${String(index + 1)}`).join(' ');

const rowAt = (rows: ReturnType<typeof tableOf>, size: number, whole: number, step: number) =>
    rows.find((entry) => entry.size === size && entry.whole === whole && entry.step === step);

describe('the edges of the table', () => {
    it('makes the whole copies of a source that has no honest answer', () => {
        const rows = tableOf(
            [
                { id: 'a', source: SOURCE, honest: once(HONEST), synonyms: [] },
                { id: 'b', source: [words(30)], honest: [], synonyms: [] },
            ],
            hasher,
        );

        expect(rowAt(rows, 5, 1, 1)?.wholeCopiesMissed).toBe(2);
        expect(rowAt(rows, 5, 0, 0)?.stepCopies).toBe(1);
    });

    // Every 6th of 60 words changed shares 10 of 102 runs of five (0.098), every 7th 16 of 96 (0.167).
    it('names the largest n that a limit is blind to', () => {
        const sources = [{ id: 'a', source: [words(60)], honest: [], synonyms: [] }];
        const row = rowAt(tableOf(sources, hasher), 5, 0.1, 1);

        expect(reportOf(sources, row ?? expect.fail('no row'), hasher).blindUpTo).toBe(6);
    });

    it('judges the copy with every 10th word changed, not a looser one', () => {
        // At 10: 30 shared runs of 112 - 30 (0.37). At 12: 35 of 112 - 35 (0.45).
        const rows = tableOf([{ id: 'a', source: [words(60)], honest: [], synonyms: [] }], hasher);

        expect(rowAt(rows, 5, 0.4, 1)?.wholeCopiesMissed).toBe(1);
    });

    it('changes the copied step by the count over the whole recipe', () => {
        const source = [words(7), 'alpha beta gamma delta epsilon zeta eta', words(3)];
        const changed = copiesOf(source, ['x.', 'y.', 'z.']).find(
            (copy) => copy.kind === 'stepChanged' && copy.nth === 10,
        );

        expect(changed?.steps.at(-1)).toBe('alpha beta zzqx delta epsilon zeta eta');
    });

    it('finds a copied step inside an honest text by the step limit alone', () => {
        const source = [words(30), SOURCE.join(' '), words(8)];
        const rows = tableOf([{ id: 'a', source, honest: once(HONEST), synonyms: [] }], hasher);

        expect(rowAt(rows, 5, 1, 0.4)?.stepsFound).toBe(1);
        expect(rowAt(rows, 5, 1, 1)?.stepsFound).toBe(0);
    });

    it('measures each run size by itself', () => {
        const sources = [{ id: 'a', source: SOURCE, honest: once(['Set it on the shelf.']), synonyms: [] }];
        const rows = tableOf(sources, hasher);

        expect(rowAt(rows, 3, 0, 0)?.honestRefused).toBe(1);
        expect(rowAt(rows, 5, 0, 0)?.honestRefused).toBe(0);
    });

    it('counts an honest text for as many as its weight says', () => {
        const honest = [{ steps: ['Set it on the shelf.'], weight: 2 }, ...once(HONEST)];
        const rows = tableOf([{ id: 'a', source: SOURCE, honest, synonyms: [] }], hasher);

        expect(rowAt(rows, 3, 0, 0)).toMatchObject({ honestRefused: 2, honestJudged: 3 });
    });
});

describe('the host of a copied step', () => {
    it('is the honest answer least like the source, never one that is over the limit by itself', () => {
        // The middle step is too short to share a run, so only a host over the limit could make it "found".
        const source = [words(20), 'Mix well now.', words(12)];
        const honest = once([words(20)], ['Something else entirely is written here for the cook.']);
        const rows = tableOf([{ id: 'a', source, honest, synonyms: [] }], hasher);

        expect(rowAt(rows, 5, 1, 0.5)?.stepsFound).toBe(0);
    });
});

describe('weigh', () => {
    const answers = (count: number, over: { shares?: boolean; read?: boolean; marked?: boolean; bad?: boolean }) =>
        Array.from({ length: count }, () => ({
            model: 'm',
            shares: false,
            read: false,
            marked: false,
            bad: false,
            ...over,
        }));

    const rate = (shareless: number, marked = false) => {
        const { unit, counted } = weigh([
            ...answers(1, { shares: true, read: true, marked, bad: true }),
            ...answers(4, { shares: true, read: true }),
            ...answers(5, { shares: true }),
            ...answers(shareless, {}),
        ]);
        const sum = (some: typeof counted) => some.reduce((total, { weight }) => total + weight, 0) / unit;

        return [sum(counted.filter((answer) => answer.bad)), sum(counted)];
    };

    it('lets each read pair stand for its like, and a marked one leave with its weight', () => {
        expect(rate(190)).toEqual([2, 200]);
        expect(rate(180)).toEqual([2, 190]);
        expect(rate(190, true)).toEqual([0, 198]);
    });
});

describe('languageRates', () => {
    const text = (language: string, recipeId: string, refused: boolean) => ({
        language,
        recipeId,
        weight: 1,
        measured: true,
        refused,
    });

    it('says "proved" from 299 recipes without a refusal, and not from 298', () => {
        const word = (count: number) =>
            languageRates(Array.from({ length: count }, (_, index) => text('en', `e${String(index)}`, false))).at(0)
                ?.word;

        expect(word(298)).toBe('holds on this set');
        expect(word(299)).toBe('proved');
    });

    it('never hides one language inside a larger one', () => {
        const english = Array.from({ length: 500 }, (_, index) => text('en', `e${String(index)}`, false));

        expect(languageRates([...english, text('de', 'd1', true)])).toMatchObject([
            { language: 'de', refused: 1, judged: 1, word: 'does not hold' },
            { language: 'en', refused: 0, judged: 500, word: 'proved' },
        ]);
    });
});
