/**
 * What the alarm says, worked out from the ringing timer, the open recipe and the clock. Mutation lens: a range note
 * for a single time or for a timer the cook added, a body for another recipe's step, a minute boundary off by one, and
 * a headline that names the typed label each fail a row here.
 */
import { stepDigestsOf } from '@kitchensink/cooking-core';
import type { RingingTimer } from '@kitchensink/cooking-core';
import { describe, expect, it } from 'vitest';

import { makeCookingRecipe } from '../../__fixtures__/makeCookingRecipe.js';
import { cookingMessages } from '../../messages.js';
import { alarmView, spokenLine } from '../alarmView.js';

const copy = cookingMessages.en;
const ENDED = 1_000_000;
const steps = (...instructions: string[]) => instructions.map((instruction, i) => ({ stepNumber: i + 1, instruction }));
const recipeOf = (...instructions: string[]) => makeCookingRecipe({ steps: steps(...instructions) });

const ringing = (instruction: string, over: Partial<RingingTimer> = {}): RingingTimer => ({
    kind: 'ringing',
    id: 't1',
    run: 1,
    recipeId: 'r1',
    stepIndex: 0,
    stepDigest: stepDigestsOf([{ stepNumber: 1, instruction }])[0] ?? '',
    ordinal: 1,
    label: undefined,
    origin: { kind: 'offer', lineIndex: 0 },
    durationMs: 1_500_000,
    endedAt: ENDED,
    ...over,
});

const viewOf = (timer: RingingTimer, recipe = recipeOf('Roast 25 minutes.'), nowMs = ENDED) =>
    alarmView({ timer, recipe, nowMs, copy });

describe('alarmView', () => {
    it('says the fallback headline from the length the timer ran, never the typed label', () => {
        const view = viewOf(ringing('Roast 25 minutes.', { label: { kind: 'typed', text: 'Pasta' } }));

        expect(view.headline).toBe('25 min timer done');
    });

    it('names the timer in the overline: the typed label, else the step', () => {
        expect(viewOf(ringing('Roast 25 minutes.', { label: { kind: 'typed', text: 'Pasta' } })).overline).toBe(
            'Pasta timer · rang just now',
        );
        expect(viewOf(ringing('Roast 25 minutes.', { origin: { kind: 'added' } })).overline).toBe(
            'Step 1 timer · rang just now',
        );
    });

    it('says "rang just now" at 59 s and "rang 1 min ago" at 60 s', () => {
        const timer = ringing('Roast 25 minutes.', { origin: { kind: 'added' } });

        expect(viewOf(timer, undefined, ENDED + 59_999).overline).toContain('rang just now');
        expect(viewOf(timer, undefined, ENDED + 60_000).overline).toBe('Step 1 timer · rang 1 min ago');
    });

    it('gives the step and its first line as the body', () => {
        expect(viewOf(ringing('Roast 25 minutes.')).body).toBe('Step 1: Roast 25 minutes.');
    });

    it('gives no body for another recipe, nor for a step edited away', () => {
        expect(viewOf(ringing('Roast 25 minutes.', { recipeId: 'other' })).body).toBeUndefined();
        expect(viewOf(ringing('Roast 25 minutes.'), recipeOf('Roast longer.')).body).toBeUndefined();
        expect(
            alarmView({ timer: ringing('Roast 25 minutes.'), recipe: undefined, nowMs: ENDED, copy }).body,
        ).toBeUndefined();
    });

    it('names the three actions and the "not yet" line from the copy', () => {
        const view = viewOf(ringing('Roast 25 minutes.'));

        expect(view.stopLabel).toBe('Stop alarm');
        expect(view.add5Label).toBe('+ 5 min');
        expect(view.add10Label).toBe('+ 10 min');
        expect(view.notYet).toBe('Not yet? Add time. The oven sets the pace.');
    });

    describe('range note', () => {
        it('shows for an offered timer whose step states one range', () => {
            const view = viewOf(ringing('Roast 20 to 25 minutes.'), recipeOf('Roast 20 to 25 minutes.'));

            expect(view.rangeNote).toBe('The recipe says 20 min to 25 min. Check it now.');
        });

        it('is absent for a single time', () => {
            expect(viewOf(ringing('Roast 25 minutes.')).rangeNote).toBeUndefined();
        });

        it('is absent for a timer the cook added', () => {
            const view = viewOf(
                ringing('Roast 20 to 25 minutes.', { origin: { kind: 'added' } }),
                recipeOf('Roast 20 to 25 minutes.'),
            );

            expect(view.rangeNote).toBeUndefined();
        });

        it('is absent when the step has two waits, because the range may not be this timer', () => {
            const text = 'Roast 20 to 25 minutes.\nRest 10 minutes.';

            expect(viewOf(ringing(text), recipeOf(text)).rangeNote).toBeUndefined();
        });

        it('is absent for another recipe, and when the step stores its own timer length', () => {
            const text = 'Roast 20 to 25 minutes.';

            expect(viewOf(ringing(text, { recipeId: 'other' }), recipeOf(text)).rangeNote).toBeUndefined();
            expect(
                viewOf(
                    ringing(text),
                    makeCookingRecipe({ steps: [{ stepNumber: 1, instruction: text, timerSeconds: 1_380 }] }),
                ).rangeNote,
            ).toBeUndefined();
        });
    });
});

describe('spokenLine', () => {
    it('joins the parts with a full stop, leaves the last part as it is, and skips an undefined one', () => {
        expect(spokenLine(['25 min timer done', 'Pasta timer · rang just now', undefined, 'Check it now.'])).toBe(
            '25 min timer done. Pasta timer · rang just now. Check it now.',
        );
    });

    it('does not double a full stop that a part already ends with', () => {
        expect(spokenLine(['Headline', 'Step 2: Roast 25 minutes.', 'Range'])).toBe(
            'Headline. Step 2: Roast 25 minutes. Range',
        );
    });

    it('strips only the full stop that ends a part, never one inside it', () => {
        expect(spokenLine(['Bake 2.5 h.', 'Next'])).toBe('Bake 2.5 h. Next');
    });
});
