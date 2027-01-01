import { describe, expect, it } from 'vitest';

import { markFacts, markPair, type Segment } from '../markFacts.js';

const marked = (steps: readonly (readonly Segment[])[]) =>
    steps.flat().flatMap(({ text, mark }) => (mark === undefined ? [] : [text]));

describe('markFacts', () => {
    it('marks each amount, name, temperature and time where our readers find it', () => {
        expect(marked(markFacts(['Bake 2 eggs at 180°C for 1 h 30 min.'], ['eggs']))).toStrictEqual([
            '2',
            'eggs',
            '180°C',
            '1 h 30 min',
        ]);
    });

    it('marks every place of a value that stands twice', () => {
        expect(marked(markFacts(['Add 2 cups.', 'Add 2 cups again.'], []))).toStrictEqual(['2', '2']);
    });

    it('keeps every character of the text, and leaves what our readers miss without a mark', () => {
        expect(markFacts(['Wait three hours.'], [])).toStrictEqual([[{ text: 'Wait three hours.' }]]);
    });
});

const withMark = (steps: readonly (readonly Segment[])[]) =>
    steps.flat().flatMap(({ text, mark }) => (mark === undefined ? [] : [[text, mark]]));

describe('markPair', () => {
    it('gives another mark to a fact that the check finds on one side only', () => {
        const { source, version } = markPair(
            ['Boil 2 eggs for 9 min at 180°C.'],
            ['Boil 2 eggs for 7 min at 180 °C.'],
            ['eggs'],
        );

        expect(withMark(source)).toStrictEqual([
            ['2', 'found'],
            ['eggs', 'found'],
            ['9 min', 'one'],
            ['180°C', 'found'],
        ]);
        expect(withMark(version).filter(([, mark]) => mark === 'one')).toStrictEqual([['7 min', 'one']]);
    });

    it('marks every place of a value that stands more often on one side', () => {
        const { source, version } = markPair(['Add 2 cups, then 2 cups.'], ['Add 2 cups.'], []);

        expect(withMark(source)).toStrictEqual([
            ['2', 'one'],
            ['2', 'one'],
        ]);
        expect(withMark(version)).toStrictEqual([['2', 'found']]);
    });

    it('tells the amount of the water from the same number of tomatoes', () => {
        const { source, version } = markPair(
            ['Add 4 tomatoes and 4 cups water.'],
            ['Put in 4 tomatoes with 3 cups water.'],
            ['tomatoes'],
        );

        expect(withMark(source)).toStrictEqual([
            ['4', 'found'],
            ['tomatoes', 'found'],
            ['4', 'one'],
        ]);
        expect(withMark(version)).toStrictEqual([
            ['4', 'found'],
            ['tomatoes', 'found'],
            ['3', 'one'],
        ]);
    });

    // The owner's page says so in these words; a reader of unit words would make that sentence false.
    it('sees no difference between 20 minutes and 20 seconds', () => {
        const { source, version } = markPair(['Wait 20 minutes.'], ['Wait 20 seconds.'], []);

        expect(withMark(source)).toStrictEqual([['20', 'found']]);
        expect(withMark(version)).toStrictEqual([['20', 'found']]);
    });

    // The key is the fact check's own, so this row follows it to a thousandth of a second.
    it('knows one time written two ways as one value', () => {
        const { source, version } = markPair(['Bake 1 h 30 min.'], ['Bake 90 min.'], []);

        expect(withMark(source)).toStrictEqual([['1 h 30 min', 'found']]);
        expect(withMark(version)).toStrictEqual([['90 min', 'found']]);
    });

    it('refuses a difference that it cannot show with a mark', () => {
        expect(() => markPair(['Open 7 up.'], ['Open it.'], ['7 up'])).toThrow('no mark');
    });
});
