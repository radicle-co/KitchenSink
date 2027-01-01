import { describe, expect, it } from 'vitest';

import { assertCutGrew, openingOf, type Cut, type Opening } from '../opening.js';

const cut = (over: Partial<Cut> = {}): Cut => ({
    choosing: ['c1'],
    judging: ['j1'],
    planting: ['p1'],
    reserve: ['r1'],
    held: ['h1'],
    ...over,
});

describe('assertCutGrew', () => {
    it('lets the judging part grow, and releases a held id to a part that chooses nothing', () => {
        expect(() => {
            assertCutGrew(cut(), cut({ judging: ['j1', 'j2', 'h1'], held: [] }));
        }).not.toThrow();
    });

    it('refuses an id that moved, one added to choosing, one released into choosing and one that is gone', () => {
        const refuses = (now: Cut) => () => {
            assertCutGrew(cut(), now);
        };

        expect(refuses(cut({ choosing: [], judging: ['j1', 'c1'] }))).toThrow(/c1/);
        expect(refuses(cut({ choosing: ['c1', 'n1'] }))).toThrow(/n1/);
        expect(refuses(cut({ choosing: ['c1', 'h1'], held: [] }))).toThrow(/h1/);
        expect(refuses(cut({ judging: [] }))).toThrow(/j1/);
        expect(refuses(cut({ judging: ['j1', 'p1'], planting: [] }))).toThrow(/p1/);
    });
});

const values = { model: 'm', templateDigest: 't', settingsDigest: 's', limitsDigest: 'l' };
const ask = (over: { marks?: readonly Opening[]; measured?: boolean; second?: boolean; values?: typeof values } = {}) =>
    openingOf(over.marks ?? [], {
        part: 'judging',
        values: over.values ?? values,
        measured: over.measured ?? true,
        secondJudgement: over.second ?? false,
        day: '2027-01-02',
    });

describe('openingOf', () => {
    const first = ask().mark ?? expect.fail('no mark');

    it('refuses the judging part while the limits are not measured', () => {
        expect(() => ask({ measured: false })).toThrow(/measured/);
    });

    it('marks the first opening, and opens again for the same four values without a mark', () => {
        expect(first).toMatchObject({ part: 'judging', independent: true, day: '2027-01-02' });
        expect(ask({ marks: [first] })).toEqual({ independent: true });
    });

    it.each(['model', 'templateDigest', 'settingsDigest', 'limitsDigest'] as const)(
        'opens for another %s only with the second judgement, and then nothing is independent',
        (field) => {
            const other = { ...values, [field]: 'x' };

            expect(() => ask({ marks: [first], values: other })).toThrow(/--second-judgement/);

            const again = ask({ marks: [first], values: other, second: true });

            expect(again.independent).toBe(false);
            expect(ask({ marks: [first, again.mark ?? first], values }).independent).toBe(false);
        },
    );

    it('keeps the mark of each part apart', () => {
        expect(ask({ marks: [{ ...first, part: 'reserve', model: 'x' }] }).mark?.independent).toBe(true);
    });
});
