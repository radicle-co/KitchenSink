import { describe, expect, it } from 'vitest';

import { markFacts, type Segment } from '../markFacts.js';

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
