/**
 * The page's view of a session (R1, R2, R4, R6, R48; AE1, AE2). Times shown beside a coming step are the recipe's
 * stored ones only; the current step's time is found in the cook's own words.
 *
 * Mutation lens: read a coming time from the words, drop the started gate on the phone's second step, keep a line
 * current after all are ticked, and a row fails.
 */
import { cookingStepsOf, stepPlace } from '@kitchensink/cooking-core';
import { describe, expect, it } from 'vitest';

import { cookingMessages } from '../../messages.js';
import { pageMessages } from '../pageMessages.js';
import { pageViewOf, type PageViewInput } from '../pageView.js';

const copy = { duration: cookingMessages.en.duration, lastStep: pageMessages.en.lastStep };

const STEPS = [
    { stepNumber: 1, instruction: 'Heat the oven.' },
    { stepNumber: 2, instruction: 'Soften the garlic for 5 min.\nDo not let it brown.' },
    { stepNumber: 3, instruction: 'Cook for 8 min.' },
    { stepNumber: 4, instruction: 'Add the orzo.\nStir it.', timerSeconds: 480 },
    { stepNumber: 5, instruction: 'Drain.' },
];

interface At {
    readonly index: number;
    readonly ticked?: readonly number[];
    readonly focusLine?: number | null;
    readonly started?: boolean;
    readonly status?: PageViewInput['session']['status'];
    readonly source?: typeof STEPS;
}

const viewAt = ({ index, ticked = [], focusLine = 0, started = false, status = 'cooking', source = STEPS }: At) => {
    const steps = cookingStepsOf(source);

    return pageViewOf({
        session: {
            steps,
            step: steps[index],
            place: stepPlace(index, steps),
            status,
            focusLine,
            isTicked: (line) => ticked.includes(line),
        },
        recipe: { steps: source },
        started,
        copy,
    });
};

/** The step page, failing the row when the view is the end. */
const stepAt = (at: At) => {
    const view = viewAt(at);

    if (view.kind !== 'step') {
        throw new Error('expected a step');
    }

    return view;
};

describe('pageViewOf', () => {
    it('draws the current line, marks the time in the words and says where the cook is', () => {
        const { now } = stepAt({ index: 1 });

        expect(now).toEqual({
            number: 2,
            total: 5,
            lines: [
                {
                    text: 'Soften the garlic for 5 min.',
                    ticked: false,
                    current: true,
                    focus: true,
                    time: { start: 22, end: 27 },
                },
                { text: 'Do not let it brown.', ticked: false, current: false, focus: false, time: undefined },
            ],
        });
    });

    it('moves the current line to the first unticked one', () => {
        const { now } = stepAt({ index: 1, ticked: [0], focusLine: 1 });

        expect(now.lines.map(({ ticked, current }) => [ticked, current])).toEqual([
            [true, false],
            [false, true],
        ]);
    });

    it('leaves no line current once every line is ticked', () => {
        const { now } = stepAt({ index: 1, ticked: [0, 1], focusLine: null });

        expect(now.lines.map(({ current }) => current)).toEqual([false, false]);
    });

    it('keeps the only line of a step current, ticked or not', () => {
        expect(stepAt({ index: 0, ticked: [0], focusLine: null }).now.lines[0]?.current).toBe(true);
    });

    it('gives the next step in full with its stored time only', () => {
        expect(stepAt({ index: 2 }).coming.next).toEqual({
            number: 4,
            lines: ['Add the orzo.', 'Stir it.'],
            time: '8 min',
        });
        // Step 3 says "8 min" and stores no time.
        expect(stepAt({ index: 1 }).coming.next).toEqual({ number: 3, lines: ['Cook for 8 min.'], time: undefined });
    });

    it('gives every later step, and the second coming step on a phone only once this step has started', () => {
        const before = stepAt({ index: 1 }).coming;
        const after = stepAt({ index: 1, started: true }).coming;

        expect(before.later.map(({ number }) => number)).toEqual([4, 5]);
        expect(before.later[0]?.lines).toEqual(['Add the orzo.', 'Stir it.']);
        expect(before.afterOnPhone).toBeUndefined();
        expect(after.afterOnPhone).toEqual({ number: 4, lines: ['Add the orzo.'], time: undefined });
        expect(after.later).toEqual(before.later);
    });

    it('has no second coming step when the next is the last', () => {
        expect(stepAt({ index: 3, started: true }).coming).toMatchObject({ later: [], afterOnPhone: undefined });
    });

    it('keeps the step before, and none on the first step', () => {
        expect(stepAt({ index: 1 }).previous).toEqual({ number: 1, lines: ['Heat the oven.'], time: undefined });
        expect(stepAt({ index: 0 }).previous).toBeUndefined();
    });

    it('says the last words on the last step only', () => {
        const last = stepAt({ index: 4 });

        expect(last.lastWords).toBe('This is the last step.');
        expect(last.coming).toEqual({ next: undefined, later: [], afterOnPhone: undefined });
        expect(stepAt({ index: 3 }).lastWords).toBeUndefined();
    });

    it('works for a recipe of one step', () => {
        const only = stepAt({ index: 0, source: [{ stepNumber: 1, instruction: 'Mix.' }] });

        expect(only.previous).toBeUndefined();
        expect(only.coming.next).toBeUndefined();
        expect(only.lastWords).toBe('This is the last step.');
    });

    it('keeps every line of a long step', () => {
        const long = Array.from({ length: 12 }, (_, line) => `Line ${String(line + 1)}.`).join('\n');

        expect(stepAt({ index: 0, source: [{ stepNumber: 1, instruction: long }] }).now.lines).toHaveLength(12);
    });

    it('is the end once the cooking is complete', () => {
        expect(viewAt({ index: 4, status: 'complete' })).toEqual({ kind: 'end' });
    });
});

describe('the line the screen reader moves to', () => {
    // A step opens at its first line (R42): a move to a later line would scroll past it.
    it.each([
        ['every line is ticked', [0, 1], null, [false, false]],
        ['the first line is ticked', [0], 1, [false, true]],
    ])('is the first line where %s', (_name, ticked, focusLine, current) => {
        const { now } = stepAt({ index: 1, ticked, focusLine });

        expect(now.lines.map((line) => line.focus)).toEqual([true, false]);
        expect(now.lines.map((line) => line.current)).toEqual(current);
    });
});
