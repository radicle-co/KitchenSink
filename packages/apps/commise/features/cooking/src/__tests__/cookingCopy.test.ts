import { fillTemplate, pluralOf, resolveMessages } from '@commise/i18n';
import { stepPlace } from '@kitchensink/cooking-core';
import { describe, expect, it, vi } from 'vitest';

import { exitOf, nameOf, navOf } from '../cookingCopy.js';
import { cookingMessages } from '../messages.js';

const en = resolveMessages(cookingMessages, 'en');

describe('the cooking copy through the house helpers', () => {
    it('fills the design’s own strings', () => {
        expect(pluralOf(en.done.title, 1, 'en')).toBe('All done');
        expect(pluralOf(en.done.title, 6, 'en')).toBe('All 6 steps done');
        expect(fillTemplate(en.next.upNext, { n: 3 })).toBe('Up next · step\u00a03');
    });

    it('says the ticked summary as one line or a count, through the shared plural rule', () => {
        expect(pluralOf(en.step.tickedSummary, 1, 'en')).toBe('You ticked 1 line');
        expect(pluralOf(en.step.tickedSummary, 2, 'en')).toBe('You ticked 2 lines');
        expect(pluralOf(en.step.tickedSummary, 0, 'en')).toBe('You ticked 0 lines');
        expect(pluralOf(en.step.tickedSummary, 12, 'en')).toBe('You ticked 12 lines');
    });
});

describe('navOf — the Back and Next pair', () => {
    const nav = (stepIndex: number, totalSteps: number) =>
        navOf({
            place: stepPlace(
                stepIndex,
                Array.from({ length: totalSteps }, (_, i) => ({ stepNumber: i + 1, lines: ['A line.'] })),
            ),
            copy: en.nav,
        });

    it('names Back for the recipe on step 1, and for the step it goes to otherwise', () => {
        expect(nav(0, 6).back).toEqual({ label: 'Back', a11yName: 'Back to the recipe' });
        expect(nav(1, 6).back).toEqual({ label: 'Back', a11yName: 'Back to step 1' });
        expect(nav(4, 6).back).toEqual({ label: 'Back', a11yName: 'Back to step 4' });
    });

    it('offers Next step, naming the step it opens', () => {
        expect(nav(1, 6).forward).toEqual({ kind: 'next', label: 'Next step', a11yName: 'Next step, step 3' });
    });

    it('is Finish on the last step', () => {
        expect(nav(5, 6).forward).toEqual({ kind: 'finish', label: 'Finish', a11yName: 'Finish' });
    });

    it('is Finish on a one-step recipe, where step 1 is also the last', () => {
        expect(nav(0, 1).forward.kind).toBe('finish');
        expect(nav(0, 1).back.a11yName).toBe('Back to the recipe');
    });
});

describe('exitOf — the Exit control every screen with a top bar shows', () => {
    it('is labelled Exit, named Exit cooking mode, and leaves through the handler it is given', () => {
        const onLeave = vi.fn();
        const exit = exitOf(en.top, onLeave);

        expect(exit.label).toBe('Exit');
        expect(exit.accessibilityLabel).toBe('Exit cooking mode');
        expect(exit.accessibilityLabel).toContain(exit.label);

        exit.onPress();

        expect(onLeave).toHaveBeenCalledTimes(1);
    });
});

describe('nameOf — the accessible name a Button takes, only when an action has one', () => {
    it('hands the fuller name through, and nothing when the label is the name', () => {
        expect(nameOf({ label: 'Back', accessibilityLabel: 'Back to step 1', onPress: vi.fn() })).toEqual({
            accessibilityLabel: 'Back to step 1',
        });
        expect(nameOf({ label: 'Finish', onPress: vi.fn() })).toEqual({});
    });
});
