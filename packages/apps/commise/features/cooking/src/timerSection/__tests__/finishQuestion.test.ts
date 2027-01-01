import { describe, expect, it } from 'vitest';

import { makeEndedAway, makePaused, makeRinging, makeRunning } from '../__fixtures__/makeSectionTimers.js';
import { finishQuestionOf } from '../finishQuestion.js';
import { timerSectionMessages } from '../timerSectionMessages.js';

const ask = (timers: Parameters<typeof finishQuestionOf>[0]) =>
    finishQuestionOf(timers, 'r1', timerSectionMessages.en, 'en');

describe('the Finish question (R31)', () => {
    it('asks nothing when only another recipe has timers', () => {
        expect(ask([makeRunning({ recipeId: 'r2' })])).toBeUndefined();
    });

    it.each([
        [[makeRunning()], '1 timer still running'],
        [[makeRunning({ id: 'a' }), makeRunning({ id: 'b' })], '2 timers still running'],
        [[makePaused()], '1 timer paused'],
        [[makeEndedAway()], '1 timer done'],
        [[makeRinging({ id: 'a' }), makeEndedAway({ id: 'b' })], '2 timers done'],
        [[makeRunning({ id: 'a' }), makeEndedAway({ id: 'b' })], '2 timers not stopped'],
    ])('says what is true (AE37)', (timers, words) => {
        expect(ask(timers)?.words).toBe(words);
    });

    it('names and counts only the timers of the recipe the cook finishes (AE39)', () => {
        const view = ask([makeRunning({ id: 'a', run: 2 }), makeRunning({ id: 'b', recipeId: 'r2' })]);

        expect(view).toEqual({
            words: '1 timer still running',
            stop: ['Stop it'],
            keep: ['Keep it'],
            timers: [{ id: 'a', run: 2 }],
        });
    });

    it('asks about all of several', () => {
        expect(ask([makeRunning({ id: 'a' }), makePaused({ id: 'b' })])).toMatchObject({
            stop: ['Stop all'],
            keep: ['Keep them'],
        });
    });
});
