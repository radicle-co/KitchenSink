/**
 * What closes an open Preview (`../finishAnswer.ts`, build spec §7.8): a fact the answer RAISED. A fact that goes away, or
 * one that stands as it did, closes nothing.
 */
import { describe, expect, it } from 'vitest';

import { finishAnswerOf, raisesSomething, sameFinishAnswer, type FinishAnswer } from '../finishAnswer.js';

type Editor = Parameters<typeof finishAnswerOf>[0];

const quiet: Editor = {
    state: { status: 'editing' },
    publishBlocked: undefined,
    statementAsk: false,
    privateFoodRefusal: undefined,
    refusedFields: new Set(),
    parked: undefined,
};
const answer = (over: Partial<Editor> = {}): FinishAnswer => finishAnswerOf({ ...quiet, ...over });

const raised: readonly (readonly [string, Partial<Editor>])[] = [
    ['the hand-off', { state: { status: 'done' } }],
    ['the slots question', { publishBlocked: { kind: 'noSlot' } }],
    ['the source question', { statementAsk: true }],
    ['a refused private food', { privateFoodRefusal: { lines: [], count: 1 } }],
    ['a refused field', { refusedFields: new Set(['title'] as const) }],
    ['a parked write', { parked: { kind: 'update', failure: 'transient' } }],
];

describe('finishAnswer', () => {
    it.each(raised)('⛔ %s is something to show, and its going away is not', (_name, over) => {
        const now = answer(over);

        expect(raisesSomething(now, answer())).toBe(true);
        expect(sameFinishAnswer(now, answer())).toBe(false);
        expect(raisesSomething(answer(), now)).toBe(false);
        expect(raisesSomething(now, now)).toBe(false);
    });

    it('⛔ a write going out, or a step between two writes, raises nothing', () => {
        expect(sameFinishAnswer(answer({ state: { status: 'finishing' } }), answer())).toBe(true);
    });

    it('⛔ the same food refused again is a new answer', () => {
        const first = answer({ privateFoodRefusal: { lines: [], count: 1 } });

        expect(raisesSomething(answer({ privateFoodRefusal: { lines: [], count: 2 } }), first)).toBe(true);
    });
});
