import { describe, expect, it } from 'vitest';

import { cookingMessages } from '../../messages.js';
import { makeEndedAway, makePaused, makeRunning } from '../__fixtures__/makeSectionTimers.js';
import { startOffer } from '../startOffer.js';
import type { StartOfferInput } from '../startOffer.js';
import { timerSectionMessages } from '../timerSectionMessages.js';

const offer = (overrides: Partial<StartOfferInput> = {}) =>
    startOffer({
        recipeId: 'r1',
        stepIndex: 0,
        lines: ['Fill the pan.', 'Boil it for 5 min.', 'Salt it.'],
        timerSeconds: 300,
        timers: [],
        refused: false,
        copy: timerSectionMessages.en,
        duration: cookingMessages.en.duration,
        ...overrides,
    });

describe('startOffer (R46, R47, R56)', () => {
    it('is nothing for a step with no stored time', () => {
        expect(offer({ timerSeconds: undefined })).toEqual({ kind: 'none' });
    });

    it.each([0, 1, 48 * 3600])('is nothing for a stored time of %i s, which no timer can have', (timerSeconds) => {
        expect(offer({ timerSeconds })).toEqual({ kind: 'none' });
    });

    it('stands under the line that holds the time (AE6)', () => {
        expect(offer()).toEqual({
            kind: 'start',
            lineIndex: 1,
            seconds: 300,
            labels: ['Start 5 min'],
            refusal: undefined,
        });
    });

    it.each([[['Boil for 5 min.', 'Rest for 5 min.']], [['Boil it until soft.']]])(
        'stands at the end of the step when two lines or no line hold the time: %j',
        (lines) => {
            expect(offer({ lines })).toMatchObject({ kind: 'start', lineIndex: undefined });
        },
    );

    it('is the started line while the step timer runs or waits paused', () => {
        const words = ['5 min timer started', 'Timer started'];

        expect(offer({ timers: [makeRunning()] })).toEqual({
            kind: 'started',
            lineIndex: 1,
            words,
            spoken: '5 minute timer started',
        });
        expect(offer({ timers: [makePaused()] })).toMatchObject({ kind: 'started' });
    });

    it.each([
        [90, '1 min 30 sec timer started'],
        [3600, '1 h timer started'],
    ])('says a length of %i s as it is shown, not in minutes', (timerSeconds, spoken) => {
        expect(offer({ timerSeconds, timers: [makeRunning()] })).toMatchObject({ kind: 'started', spoken });
    });

    it('is the done line once the step timer ended', () => {
        expect(offer({ timers: [makeEndedAway()] })).toMatchObject({
            kind: 'done',
            words: ['5 min timer done', 'Timer done'],
            spoken: '5 min timer done',
        });
    });

    it.each([
        ['another step', makeRunning({ stepIndex: 2 })],
        ['another recipe', makeRunning({ recipeId: 'r2' })],
        ["the cook's own timer on this step", makeRunning({ origin: { kind: 'added' } })],
    ])('stays Start while the only timer is of %s (AE38)', (_, timer) => {
        expect(offer({ timers: [timer] })).toMatchObject({ kind: 'start' });
    });

    it('keeps the offer of step 4 while a timer the cook added runs on it', () => {
        const added = makeRunning({ stepIndex: 3, origin: { kind: 'added' } });

        expect(offer({ stepIndex: 3, timers: [added] })).toMatchObject({ kind: 'start' });
    });

    it('says the limit after a refused Start', () => {
        expect(offer({ refused: true })).toHaveProperty(
            'refusal',
            'You can run 10 timers at once. Stop one to add another.',
        );
    });
});
