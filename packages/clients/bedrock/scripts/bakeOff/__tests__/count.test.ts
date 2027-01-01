import { describe, expect, it } from 'vitest';

import { countModel, percentile95, type RecipeRun, type Try } from '../count.js';

const shown = (milliseconds = 1_000, micros = 10): Try => ({
    milliseconds,
    micros,
    judged: {
        verdict: 'shown',
        steps: ['x'],
        missing: [],
        added: [],
        whole: 0,
        step: 0,
        stepShared: 0,
        sentences: 1,
        characters: 1,
    },
});

const lost = (milliseconds = 1_000): Try => {
    const made = shown(milliseconds);

    return { ...made, judged: { ...made.judged, verdict: 'facts', missing: ['amount'], added: ['time'] } };
};

const run = (recipeId: string, tries: readonly Try[], over: Partial<RecipeRun> = {}): RecipeRun => ({
    recipeId,
    groups: ['language en'],
    tries,
    missing: false,
    ...over,
});
const many = (count: number, tries: readonly Try[], prefix: string): RecipeRun[] =>
    Array.from({ length: count }, (_, index) => run(`${prefix}${String(index)}`, tries));

describe('countModel', () => {
    it('counts shown recipes after one, two and three attempts', () => {
        const counted = countModel([
            run('a', [shown()]),
            run('b', [lost(), shown()]),
            run('c', [lost(), lost(), shown()]),
        ]);

        expect(counted.shownAfter).toEqual([1, 2, 3]);
        expect(counted.refusals).toEqual({ facts: 3 });
        expect(counted.lost).toEqual({ amount: 3 });
        expect(counted.added).toEqual({ time: 3 });
        expect(counted.micros).toBe(60);
        expect(counted.spreads.sentences).toEqual({ least: 1, middle: 1, most: 1 });
        expect(countModel([]).spreads.whole).toBeUndefined();
        expect(counted.withoutRatio).toBe(0);
    });

    it('meets the floor of 90 in 100 at 108 of 120 and not at 107', () => {
        const at = (good: number) =>
            countModel([...many(good, [shown()], 'y'), ...many(120 - good, [lost(), lost(), lost()], 'n')]).floors;

        expect(at(108).shown).toBe('met');
        expect(at(107).shown).toBe('failed');
    });

    it('reads the floor of 30 seconds from two attempts, over means over', () => {
        const at = (slow: number) =>
            countModel([...many(100 - slow, [shown(30_000)], 'f'), ...many(slow, [lost(20_000), shown(10_001)], 's')])
                .floors.time;

        expect(at(5)).toBe('met');
        expect(at(6)).toBe('failed');
        // A third attempt's time is no part of it.
        expect(countModel(many(10, [lost(1), lost(1), shown(90_000)], 't')).floors.time).toBe('met');
    });

    it('gives no verdict while an attempt is missing, and does not call the recipe refused', () => {
        const counted = countModel([run('a', [shown()]), run('b', [lost()], { missing: true })]);

        expect(counted.missing).toEqual(['b']);
        expect(counted.floors).toEqual({ shown: 'open', time: 'open' });
    });

    it('draws no conclusion under five recipes asked, whatever the answers', () => {
        const groups = (count: number) => countModel(many(count, [lost(), lost(), shown()], 'g')).groups;

        expect(groups(4)).toEqual([{ group: 'language en', asked: 4, shown: 4, conclusion: false }]);
        expect(groups(5)).toEqual([{ group: 'language en', asked: 5, shown: 5, conclusion: true }]);
    });
});

describe('percentile95', () => {
    it('is the smallest value that 95 in 100 are at or under', () => {
        expect(percentile95([])).toBeUndefined();
        expect(percentile95(Array.from({ length: 20 }, (_, index) => 20 - index))).toBe(19);
        expect(percentile95(Array.from({ length: 21 }, (_, index) => index + 1))).toBe(20);
    });
});
