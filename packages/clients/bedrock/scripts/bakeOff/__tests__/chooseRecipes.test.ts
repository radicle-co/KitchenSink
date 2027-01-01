import { describe, expect, it } from 'vitest';

import { choiceList, ownerList, type Candidate30 } from '../chooseRecipes.js';

const make = (id: string, over: Partial<Candidate30> = {}): Candidate30 => ({
    id,
    language: 'en',
    tags: [],
    facts: 0,
    stepDifference: 0,
    nearness: 0,
    ...over,
});
const many = (count: number, from = 100, over: Partial<Candidate30> = {}): Candidate30[] =>
    Array.from({ length: count }, (_, index) => make(`e${String(from + index)}`, over));

describe('choiceList', () => {
    it('takes two of each safety category, the most facts first and the lower id on a tie', () => {
        const pool = [
            make('e003', { tags: ['safety1'], facts: 2 }),
            make('e002', { tags: ['safety1'], facts: 2 }),
            make('e001', { tags: ['safety1'], facts: 1 }),
        ];

        expect(choiceList(pool).slice(0, 2)).toStrictEqual(['e002', 'e003']);
    });

    it.each(['safety1', 'safety7'])('takes exactly two of %s, not one and not three', (tag) => {
        const three = ['e001', 'e002', 'e003'].map((id) => make(id, { tags: [tag], facts: 1 }));
        const chosen = choiceList([...three, ...many(40, 100, { facts: 5 })]);

        expect(chosen).toContain('e002');
        expect(chosen).not.toContain('e003');
    });

    it('takes no safety category from a recipe that is not in English', () => {
        const pool = [make('e001', { tags: ['safety1'], language: 'de' }), make('e002', { tags: ['safety1'] })];

        expect(choiceList(pool)).toStrictEqual(['e002', 'e001']);
    });

    it('takes six not in English, one of each language before a second one', () => {
        const pool = [
            ...['e001', 'e002', 'e003', 'e004', 'e005', 'e006'].map((id) => make(id, { language: 'de', facts: 9 })),
            make('e007', { language: 'fr' }),
            ...many(40, 100, { facts: 99 }),
        ];

        expect(choiceList(pool).slice(0, 6)).toStrictEqual(['e001', 'e007', 'e002', 'e003', 'e004', 'e005']);
    });

    it('fills up to 30 by the number of facts, so a short group spills into the last one', () => {
        const chosen = choiceList([...many(40), make('e999', { facts: 5 })]);

        expect(chosen).toHaveLength(30);
        expect(chosen[0]).toBe('e999');
        expect(new Set(chosen).size).toBe(30);
    });

    it('takes all of a pool under 30', () => {
        expect(choiceList(many(3))).toStrictEqual(['e100', 'e101', 'e102']);
    });
});

describe('ownerList', () => {
    it('takes one of each safety category, then the step differences, then those nearest to the limit', () => {
        const pool = [
            make('e001', { tags: ['safety2'] }),
            make('e002', { tags: ['safety2'] }),
            ...many(7, 10, { stepDifference: 4 }),
            ...many(6, 30, { nearness: 0.9 }),
            ...many(30, 50, { facts: 1 }),
        ];
        const chosen = ownerList(pool);

        expect(chosen.slice(0, 1)).toStrictEqual(['e001']);
        expect(chosen.slice(1, 8)).toStrictEqual(['e10', 'e11', 'e12', 'e13', 'e14', 'e15', 'e16']);
        expect(chosen.slice(8, 14)).toStrictEqual(['e30', 'e31', 'e32', 'e33', 'e34', 'e35']);
        expect(chosen).toHaveLength(30);
        expect(chosen).not.toContain('e002');
    });
});
