import { describe, expect, it } from 'vitest';

import { scoreComparison, type ComparisonItem, type Side } from '../scoreComparison.js';
import type { Answer } from '../scoreReading.js';

type Word = 'easier' | 'same' | 'harder';

/** One line of a comparison: what stands behind its label, and what the reader said of OUR text. */
interface Line {
    readonly planted: ComparisonItem['planted'];
    readonly word: Word;
}

const lines = (count: number, word: Word, planted: ComparisonItem['planted'] = null): Line[] =>
    Array.from({ length: count }, () => ({ planted, word }));

const controls = (reworded: readonly Word[] = ['same', 'same', 'same']): Line[] => [
    ...lines(3, 'harder', 'harder'),
    ...reworded.map((word) => ({ planted: 'reworded' as const, word })),
];

/** The key and the answers of these lines, with our text on the side that `sideOf` names. */
function read(given: readonly Line[], sideOf: (index: number) => Side = (index) => (index % 2 === 0 ? 'A' : 'B')) {
    const key: ComparisonItem[] = given.map(({ planted }, index) => ({
        label: `r${String(index)}`,
        recipeId: `e${String(index)}`,
        model: 'm1',
        attempt: planted === null ? 1 : null,
        planted,
        ours: sideOf(index),
    }));
    const answers: Answer[] = given.map(({ word }, index) => {
        const ours = sideOf(index);
        const theirs = ours === 'A' ? 'B' : 'A';
        const easierSide = word === 'easier' ? ours : theirs;
        const answer = word === 'same' ? 'same' : `${easierSide} easier`;

        return { label: `r${String(index)}`, answer: [answer] };
    });

    return { key, answers };
}

const scoreOf = (given: readonly Line[], sideOf?: (index: number) => Side) => {
    const { key, answers } = read(given, sideOf);

    return scoreComparison(key, answers);
};

const results = (easier: number, same: number, harder: number): Line[] => [
    ...lines(easier, 'easier'),
    ...lines(same, 'same'),
    ...lines(harder, 'harder'),
];

describe('scoreComparison', () => {
    it('turns each answer into a word about our text, on whichever side it stood', () => {
        const given = [...results(20, 7, 3), ...controls()];
        const counted = { kind: 'counted', easier: 20, same: 7, harder: 3, notes: [] };

        expect(scoreOf(given)).toStrictEqual(counted);
        expect(scoreOf(given, (index) => (index % 2 === 0 ? 'B' : 'A'))).toStrictEqual(counted);
    });

    it('turns the numbers round when the reader’s sides are turned', () => {
        const { key, answers } = read([...results(20, 7, 3), ...controls()], () => 'A');
        const turned = key.map((item) => (item.planted === null ? { ...item, ours: 'B' as const } : item));

        expect(scoreComparison(turned, answers)).toMatchObject({ easier: 3, same: 7, harder: 20 });
    });

    // A first word that is not the one of a fault reading's nothing-to-mark, and one that is.
    it.each([
        ['A easier', 'B easier'],
        ['same', 'B easier'],
    ])('refuses the two words %s and %s in one answer', (...words) => {
        const { key, answers } = read(controls());
        const two = answers.map((entry) => ({ ...entry, answer: words }));

        expect(() => scoreComparison(key, two)).toThrow('r0 has an answer that this reading does not take');
    });

    it.each([
        ['a harder control called the same', [...lines(2, 'harder', 'harder'), ...lines(1, 'same', 'harder')]],
        ['a harder control called easier', [...lines(2, 'harder', 'harder'), ...lines(1, 'easier', 'harder')]],
    ])('does not count with %s', (_, harder) => {
        const given = [...results(30, 0, 0), ...harder, ...lines(3, 'same', 'reworded')];

        expect(scoreOf(given)).toMatchObject({ kind: 'missed' });
        expect(scoreOf(given)).not.toHaveProperty('easier');
    });

    it.each<[string, Word[]]>([
        ['both easier', ['easier', 'easier', 'same']],
        ['both harder', ['harder', 'harder', 'same']],
        ['one of each', ['easier', 'harder', 'same']],
    ])('does not count with two reworded controls not called the same, %s', (_, reworded) => {
        expect(scoreOf([...results(30, 0, 0), ...controls(reworded)])).toStrictEqual({
            kind: 'missed',
            missed: [
                { recipeId: 'e33', model: 'm1', attempt: null },
                { recipeId: 'e34', model: 'm1', attempt: null },
            ],
        });
    });

    it.each<Word>(['easier', 'harder'])('counts with one reworded control called %s', (word) => {
        expect(scoreOf([...results(30, 0, 0), ...controls([word, 'same', 'same'])])).toMatchObject({
            kind: 'counted',
        });
    });

    it.each([
        [3, []],
        [4, ['out: harder in more than 3']],
    ])('says of %i harder results %j', (harder, notes) => {
        expect(scoreOf([...results(30 - harder, 0, harder), ...controls()])).toMatchObject({ notes });
    });

    it.each([
        [15, []],
        [14, ['fewer than 15 easier: to the product owner']],
    ])('says of %i easier results %j', (easier, notes) => {
        expect(scoreOf([...results(easier, 30 - easier, 0), ...controls()])).toMatchObject({ notes });
    });

    it('draws no conclusion from another number of results than 30', () => {
        expect(scoreOf([...results(5, 20, 4), ...controls()])).toStrictEqual({
            kind: 'counted',
            easier: 5,
            same: 20,
            harder: 4,
            notes: ['no conclusion'],
        });
    });
});
