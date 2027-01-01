import { describe, expect, it } from 'vitest';

import { chooseLimits, type TableRow } from '../choice.js';

const row = (over: Partial<TableRow> = {}): TableRow => ({
    size: 5,
    whole: 0.1,
    step: 0.4,
    honestRefused: 0,
    honestJudged: 100,
    wholeCopiesMissed: 0,
    stepsFound: 50,
    stepCopies: 100,
    ...over,
});

const chosen = (...rows: readonly TableRow[]) => {
    const picked = chooseLimits(rows);

    return picked === undefined ? undefined : [picked.size, picked.whole, picked.step];
};

describe('chooseLimits', () => {
    it('drops a pair that refuses more than 1 in 100 honest rewrites: 1 of 100 stays, 2 falls', () => {
        expect(chosen(row({ honestRefused: 1 }))).toEqual([5, 0.1, 0.4]);
        expect(chosen(row({ honestRefused: 2 }))).toBeUndefined();
        expect(chosen(row({ honestRefused: 2, stepsFound: 99 }), row({ step: 0.3, stepsFound: 10 }))).toEqual([
            5, 0.1, 0.3,
        ]);
    });

    it('drops a pair that misses one whole copy', () => {
        expect(chosen(row({ wholeCopiesMissed: 1, stepsFound: 99 }), row({ step: 0.3 }))).toEqual([5, 0.1, 0.3]);
    });

    it('then takes the most found steps', () => {
        expect(chosen(row({ step: 0.3, stepsFound: 60 }), row({ step: 0.4, stepsFound: 59 }))).toEqual([5, 0.1, 0.3]);
    });

    it('takes 5 when it is about equal: 5 points in 100 behind still wins, 6 loses', () => {
        const four = (stepsFound: number) => row({ size: 4, stepsFound });

        expect(chosen(row({ stepsFound: 50 }), four(49))).toEqual([5, 0.1, 0.4]);
        expect(chosen(row({ stepsFound: 50 }), four(55))).toEqual([5, 0.1, 0.4]);
        expect(chosen(row({ stepsFound: 50 }), four(56))).toEqual([4, 0.1, 0.4]);
        expect(chosen(four(56), row({ size: 3, stepsFound: 57 }))).toEqual([3, 0.1, 0.4]);
    });

    it('counts about equal in whole numbers: 6 steps of 120 are 5 in 100', () => {
        const of = (size: 4 | 5, stepsFound: number) => row({ size, stepsFound, stepCopies: 120 });

        expect(chosen(of(5, 71), of(4, 77))).toEqual([5, 0.1, 0.4]);
        expect(chosen(of(5, 70), of(4, 77))).toEqual([4, 0.1, 0.4]);
    });

    it('takes, of equals, the loosest step and then the strictest whole that refuses no more', () => {
        const equals = (strictRefused: number) => [
            row({ whole: 1, step: 0.4 }),
            row({ whole: 0.15, step: 0.4 }),
            row({ whole: 0.1, step: 0.4, honestRefused: strictRefused }),
            row({ whole: 0.15, step: 0.35 }),
        ];

        expect(chosen(...equals(1))).toEqual([5, 0.15, 0.4]);
        expect(chosen(...equals(0))).toEqual([5, 0.1, 0.4]);
        expect(chosen(row({ whole: 1, honestRefused: 1 }), row({ whole: 0.1, honestRefused: 1 }))).toEqual([
            5, 0.1, 0.4,
        ]);
    });

    it('never takes a step limit above 0.40 at a run of 5, and does at a run of 4', () => {
        expect(chosen(row({ step: 0.45, stepsFound: 99 }), row({ step: 0.4 }))).toEqual([5, 0.1, 0.4]);
        expect(chosen(row({ size: 4, step: 0.45, stepsFound: 99 }), row({ size: 4 }))).toEqual([4, 0.1, 0.45]);
    });

    it('holds nothing when no pair is left', () => {
        expect(chosen()).toBeUndefined();
        expect(chosen(row({ honestJudged: 0 }))).toBeUndefined();
    });
});
