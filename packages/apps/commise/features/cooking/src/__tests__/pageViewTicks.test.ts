/**
 * Which line is current when the cook ticks in her own order, and takes a tick back.
 *
 * Mutation lens: take the line after the last tick as the current one, and a row fails.
 */
import { cookingStepsOf, stepPlace } from '@kitchensink/cooking-core';
import { describe, expect, it } from 'vitest';

import { cookingMessages } from '../messages.js';
import { pageMessages } from '../page/pageMessages.js';
import { pageViewOf } from '../page/pageView.js';

const STEPS = [{ stepNumber: 1, instruction: 'Soften the garlic.\nAdd the orzo.\nStir it.' }];

const linesAt = (ticked: readonly number[], focusLine: number) => {
    const steps = cookingStepsOf(STEPS);
    const view = pageViewOf({
        session: {
            steps,
            step: steps[0],
            place: stepPlace(0, steps),
            status: 'cooking',
            focusLine,
            isTicked: (line) => ticked.includes(line),
        },
        recipe: { steps: STEPS },
        started: false,
        copy: { duration: cookingMessages.en.duration, lastStep: pageMessages.en.lastStep },
    });

    if (view.kind !== 'step') {
        throw new Error('expected a step');
    }

    return view.now.lines.map(({ ticked: done, current }) => [done, current]);
};

describe('the current line', () => {
    it('stays the first unticked line when a later one is ticked first', () => {
        expect(linesAt([1], 0)).toEqual([
            [false, true],
            [true, false],
            [false, false],
        ]);
    });

    it('goes back to a line whose tick is taken back', () => {
        expect(linesAt([0, 1], 2)).toEqual([
            [true, false],
            [true, false],
            [false, true],
        ]);
        expect(linesAt([1], 0)[0]).toEqual([false, true]);
    });
});
