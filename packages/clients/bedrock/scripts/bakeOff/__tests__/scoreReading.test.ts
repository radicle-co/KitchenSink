import { describe, expect, it } from 'vitest';

import { scoreFirst, scoreSecond, type Answer, type KeyItem } from '../scoreReading.js';

const key: readonly KeyItem[] = [
    { label: 'r001', recipeId: 'e001', model: 'm1', planted: null, attempt: 1 },
    { label: 'r002', recipeId: 'e002', model: 'm1', planted: 'lost', attempt: null },
    { label: 'r003', recipeId: 'e003', model: 'm1', planted: null, attempt: 2 },
];
const answers = (...words: string[][]): Answer[] =>
    words.map((answer, index) => ({ label: `r00${String(index + 1)}`, answer }));

describe('scoreFirst', () => {
    it('counts the real results when every planted fault is named by its kind', () => {
        const outcome = scoreFirst('reading', key, answers(['kept'], ['changed', 'lost'], ['added']));

        expect(outcome).toStrictEqual({
            kind: 'counted',
            counts: { kept: 1, added: 1 },
            marked: [{ recipeId: 'e003', model: 'm1', attempt: 2, answer: ['added'] }],
        });
    });

    it('does not count a reading that calls a planted fault by another kind', () => {
        const outcome = scoreFirst('reading', key, answers(['kept'], ['changed'], ['added']));

        expect(outcome).toStrictEqual({
            kind: 'missed',
            missed: [{ recipeId: 'e002', model: 'm1', attempt: null }],
            marked: [{ recipeId: 'e003', model: 'm1', attempt: 2, answer: ['added'] }],
        });
    });

    it.each([
        ['a label without an answer', answers(['kept'], ['lost']), 'r003 has no answer'],
        ['a label answered twice', [...answers(['kept'], ['lost'], ['kept']), ...answers(['kept'])], 'r001'],
        ['an unknown label', [...answers(['kept'], ['lost'], ['kept']), { label: 'r009', answer: ['kept'] }], 'r009'],
        ['a word of another reading', answers(['honest'], ['lost'], ['kept']), 'r001'],
        ['kept beside a fault', answers(['kept', 'lost'], ['lost'], ['kept']), 'r001'],
    ])('refuses %s', (_, given, message) => {
        expect(() => scoreFirst('reading', key, given)).toThrow(message);
    });

    it('marks the honest ones of the refused results', () => {
        const refused = key.filter((entry) => entry.planted === null);
        const given = [
            { label: 'r001', answer: ['honest'] },
            { label: 'r003', answer: ['rightly refused'] },
        ];

        expect(scoreFirst('refused', refused, given)).toStrictEqual({
            kind: 'counted',
            counts: { honest: 1, 'rightly refused': 1 },
            marked: [{ recipeId: 'e001', model: 'm1', attempt: 1, answer: ['honest'] }],
        });
    });
});

describe('scoreSecond', () => {
    const first = [{ recipeId: 'e003', model: 'm1', attempt: 2, answer: ['added'] }];
    const named = (recipeId: string, attempt: number) => ({ recipeId, model: 'm1', attempt });
    const second = answers(['kept'], ['lost'], ['kept']);

    it('is not clean while a mark of the first reader is open, and names it', () => {
        expect(scoreSecond(key, second, first, [])).toMatchObject({
            clean: false,
            open: [named('e003', 2)],
            faults: [],
        });
    });

    it('is clean once every first mark is settled as none', () => {
        const settled = [{ ...named('e003', 2), verdict: 'none' as const, reason: 'the source says so' }];

        expect(scoreSecond(key, second, first, settled)).toMatchObject({ clean: true, open: [], faults: [] });
    });

    it('is not clean when a first mark is settled as a fault', () => {
        const settled = [{ ...named('e003', 2), verdict: 'fault' as const, reason: 'added' }];

        expect(scoreSecond(key, second, first, settled)).toMatchObject({ clean: false, faults: [named('e003', 2)] });
    });

    it('is not clean when the second reader marks a result himself', () => {
        const given = answers(['changed'], ['lost'], ['kept']);

        expect(scoreSecond(key, given, [], [])).toMatchObject({ clean: false, faults: [named('e001', 1)] });
    });

    it('stops when the second reader misses a planted fault too', () => {
        expect(scoreSecond(key, answers(['kept'], ['kept'], ['kept']), first, [])).toStrictEqual({
            kind: 'missedAgain',
            missed: [{ recipeId: 'e002', model: 'm1', attempt: null }],
        });
    });

    it('keeps two results of one recipe apart by model and attempt', () => {
        const other = [...key, { label: 'r004', recipeId: 'e003', model: 'm2', planted: null, attempt: 1 }];
        const given = [...second, { label: 'r004', answer: ['changed'] }];
        const settled = [{ ...named('e003', 1), verdict: 'none' as const, reason: 'another attempt' }];

        expect(scoreSecond(other, given, first, settled)).toMatchObject({
            open: [named('e003', 2)],
            faults: [{ recipeId: 'e003', model: 'm2', attempt: 1 }],
        });
    });

    it('names each fault with its model and with the words of both readers, each once', () => {
        const two: readonly KeyItem[] = [...key, { ...named('e001', 1), label: 'r004', model: 'm2', planted: null }];
        const given = [
            { label: 'r001', answer: ['wrong order'] },
            { label: 'r002', answer: ['lost'] },
            { label: 'r003', answer: ['added', 'changed'] },
            { label: 'r004', answer: ['kept'] },
        ];
        const marks = [
            { ...named('e003', 2), answer: ['added'] },
            { ...named('e001', 1), model: 'm2', answer: ['wrong order'] },
        ];
        const settled = [named('e003', 2), { ...named('e001', 1), model: 'm2' }].map((mark) => ({
            ...mark,
            verdict: 'fault' as const,
            reason: 'r',
        }));

        expect(scoreSecond(two, given, marks, settled)).toMatchObject({
            faults: [
                { recipeId: 'e001', model: 'm1', answer: ['wrong order'] },
                { recipeId: 'e003', model: 'm1', answer: ['added', 'changed'] },
                { recipeId: 'e001', model: 'm2', answer: ['wrong order'] },
            ],
        });
    });

    it('refuses two settlements of one result', () => {
        const twice = (['fault', 'none'] as const).map((verdict) => ({ ...named('e003', 2), verdict, reason: 'r' }));

        expect(() => scoreSecond(key, second, first, twice)).toThrow('e003 is settled twice');
    });
});
