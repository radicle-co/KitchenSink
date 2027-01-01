/**
 * The shape of the job before step 1: the total, the prep, and one row per step or run of steps. The cases are the
 * acceptance examples of Before you start, so each row is a recipe a cook could really have.
 */
import { describe, expect, it } from 'vitest';

import { offerSecondsOf } from '../duration.js';
import { jobShapeOf, type JobStepInput } from '../jobShape.js';

const step = (stepNumber: number, ...lines: readonly string[]): JobStepInput => ({ stepNumber, lines });

/** The roast: a stated 3 h is never read, prep is 20 min, step 2 waits 1 h 30 and step 4 waits 20 min. */
const ROAST: readonly JobStepInput[] = [
    step(1, 'Heat the oven.'),
    step(2, 'Roast for 1 h 30.'),
    step(3, 'Make the gravy.'),
    step(4, 'Rest for 20 min.'),
    step(5, 'Carve it.'),
    step(6, 'Serve it.'),
];

describe('jobShapeOf, the roast', () => {
    it('is partial, with the rows in step order and the untimed steps grouped', () => {
        expect(jobShapeOf({ prepTimeMinutes: 20, steps: ROAST })).toEqual({
            prepSeconds: 1_200,
            total: { kind: 'partial', seconds: 7_800 },
            rows: [
                { kind: 'untimed', fromStep: 1, toStep: 1 },
                { kind: 'wait', stepNumber: 2, waits: [{ seconds: 5_400, offers: true, lineIndex: 0 }] },
                { kind: 'untimed', fromStep: 3, toStep: 3 },
                { kind: 'wait', stepNumber: 4, waits: [{ seconds: 1_200, offers: true, lineIndex: 0 }] },
                { kind: 'untimed', fromStep: 5, toStep: 6 },
            ],
        });
    });

    it.each([undefined, 0, -3, Number.NaN, Number.POSITIVE_INFINITY])(
        'has no prep and reads noPrep for a prep of %s',
        (prepTimeMinutes) => {
            const shape = jobShapeOf({ prepTimeMinutes, steps: ROAST });

            expect(shape.prepSeconds).toBeUndefined();
            expect(shape.total).toEqual({ kind: 'noPrep' });
            expect(shape.rows).toHaveLength(5);
        },
    );
});

describe('jobShapeOf, about and partial', () => {
    it('is about when every step has a counted wait (mutant: about with an untimed step)', () => {
        const steps = [step(1, 'Chill for 30 minutes.'), step(2, 'Bake for 20 minutes.')];

        expect(jobShapeOf({ prepTimeMinutes: 10, steps }).total).toEqual({ kind: 'about', seconds: 3_600 });
        expect(jobShapeOf({ prepTimeMinutes: 10, steps: [...steps, step(3, 'Serve.')] }).total).toEqual({
            kind: 'partial',
            seconds: 3_600,
        });
    });

    it('counts two waits of one step, both, in one row', () => {
        const shape = jobShapeOf({
            prepTimeMinutes: 10,
            steps: [step(1, 'Roast for 1 h 30.', 'Then rest for 20 min.')],
        });

        expect(shape.rows).toEqual([
            {
                kind: 'wait',
                stepNumber: 1,
                waits: [
                    { seconds: 5_400, offers: true, lineIndex: 0 },
                    { seconds: 1_200, offers: true, lineIndex: 1 },
                ],
            },
        ]);
        expect(shape.total).toEqual({ kind: 'about', seconds: 7_200 });
    });

    it('counts a stored timer once, with the same seconds as the wait', () => {
        const shape = jobShapeOf({
            prepTimeMinutes: 10,
            steps: [{ stepNumber: 1, storedSeconds: 1_500, lines: ['Heat it.', 'Bake 10 minutes.', 'Cool it.'] }],
        });

        expect(shape.rows).toEqual([{ kind: 'wait', stepNumber: 1, waits: [{ seconds: 1_500, offers: true }] }]);
        expect(shape.total).toEqual({ kind: 'about', seconds: 2_100 });
    });

    it('counts the low end of a range and keeps the high end in the row', () => {
        const shape = jobShapeOf({ prepTimeMinutes: 10, steps: [step(1, 'Bake for 20-25 minutes.')] });

        expect(shape.rows).toEqual([
            {
                kind: 'wait',
                stepNumber: 1,
                waits: [{ seconds: 1_200, highSeconds: 1_500, offers: true, lineIndex: 0 }],
            },
        ]);
        expect(shape.total).toEqual({ kind: 'about', seconds: 1_800 });
    });

    it('is partial with prep alone when no step has a readable time', () => {
        expect(jobShapeOf({ prepTimeMinutes: 20, steps: [step(1, 'Season.')] }).total).toEqual({
            kind: 'partial',
            seconds: 1_200,
        });
    });

    it('is partial, not about, for a recipe with no steps', () => {
        expect(jobShapeOf({ prepTimeMinutes: 20, steps: [] })).toEqual({
            prepSeconds: 1_200,
            total: { kind: 'partial', seconds: 1_200 },
            rows: [],
        });
    });
});

describe('jobShapeOf, a step the reader cannot read', () => {
    it('is its own readStep row, counts nothing, and makes the total partial (mutant: 15 minutes shown)', () => {
        const shape = jobShapeOf({
            prepTimeMinutes: 20,
            steps: [step(1, 'Mix.'), step(2, 'Bake 10 minutes, then rest 5 minutes.'), step(3, 'Serve.')],
        });

        expect(shape.rows).toEqual([
            { kind: 'untimed', fromStep: 1, toStep: 1 },
            { kind: 'readStep', stepNumber: 2 },
            { kind: 'untimed', fromStep: 3, toStep: 3 },
        ]);
        expect(shape.total).toEqual({ kind: 'partial', seconds: 1_200 });
    });

    it('counts nothing from a step with a one line and a many line (mutant: the one line is counted)', () => {
        const shape = jobShapeOf({
            prepTimeMinutes: 20,
            steps: [step(1, 'Rest for 20 min.', 'Bake 10 minutes, then rest 5 minutes.')],
        });

        expect(shape.rows).toEqual([{ kind: 'readStep', stepNumber: 1 }]);
        expect(shape.total).toEqual({ kind: 'partial', seconds: 1_200 });
    });
});

describe('jobShapeOf, no times', () => {
    it.each([0, undefined])('reads noTimes for prep %s and no readable time', (prepTimeMinutes) => {
        expect(jobShapeOf({ prepTimeMinutes, steps: [step(1, 'Season to taste.'), step(2, 'Serve.')] })).toEqual({
            prepSeconds: undefined,
            total: { kind: 'noTimes' },
            rows: [{ kind: 'untimed', fromStep: 1, toStep: 2 }],
        });
    });

    it('reads noTimes, not noPrep, when the only step cannot be read', () => {
        expect(
            jobShapeOf({ prepTimeMinutes: 0, steps: [step(1, 'Bake 10 minutes, then rest 5 minutes.')] }).total,
        ).toEqual({ kind: 'noTimes' });
    });
});

describe('jobShapeOf, times outside the timer bounds', () => {
    it('counts a 48 hour wait in the total and the row, with no timer offered', () => {
        const shape = jobShapeOf({
            prepTimeMinutes: 20,
            steps: [step(1, 'Marinate for 48 hours.'), step(2, 'Cook it.'), step(3, 'Serve it.')],
        });

        expect(shape.rows).toEqual([
            { kind: 'wait', stepNumber: 1, waits: [{ seconds: 172_800, offers: false, lineIndex: 0 }] },
            { kind: 'untimed', fromStep: 2, toStep: 3 },
        ]);
        expect(shape.total).toEqual({ kind: 'partial', seconds: 174_000 });
    });

    it('treats a 2 second time as no time: the step is untimed (mutant: it is a readStep row)', () => {
        expect(jobShapeOf({ prepTimeMinutes: 0, steps: [step(1, 'Whisk 2 seconds.')] })).toEqual({
            prepSeconds: undefined,
            total: { kind: 'noTimes' },
            rows: [{ kind: 'untimed', fromStep: 1, toStep: 1 }],
        });
    });
});

describe('jobShapeOf, the total rounds up to 5 minutes', () => {
    it.each([
        ['an exact multiple stays', 3, 'Rest 2 minutes.', 300],
        ['one second over goes to the next', 3, 'Rest 2 minutes 1 second.', 600],
        ['a short total goes up to 5 minutes', 1, 'Rest 2 minutes.', 300],
    ])('%s', (_name, prepMinutes, line, seconds) => {
        expect(jobShapeOf({ prepTimeMinutes: prepMinutes, steps: [step(1, line)] }).total).toEqual({
            kind: 'about',
            seconds,
        });
    });
});

describe('jobShapeOf, step numbers', () => {
    it('groups untimed steps across a step number the recipe skipped, and reads the number a step carries', () => {
        expect(
            jobShapeOf({ prepTimeMinutes: 0, steps: [step(1, 'Mix.'), step(3, 'Serve.'), step(4, 'Rest 5 minutes.')] })
                .rows,
        ).toEqual([
            { kind: 'untimed', fromStep: 1, toStep: 3 },
            { kind: 'wait', stepNumber: 4, waits: [{ seconds: 300, offers: true, lineIndex: 0 }] },
        ]);
    });
});

describe('jobShapeOf, a time that repeats is not an exact wait (P56)', () => {
    it('is partial, not about, when a counted wait repeats: the step takes at least twice that long', () => {
        const steps = [step(1, 'Chill for 30 minutes.'), step(2, 'Fry 10 minutes each side.')];

        expect(jobShapeOf({ prepTimeMinutes: 10, steps }).total).toEqual({ kind: 'partial', seconds: 3_000 });
    });

    it('counts the repeat wait once, at its low end, and still lists it in its row', () => {
        const shape = jobShapeOf({ prepTimeMinutes: 10, steps: [step(1, 'Fry 3 minutes per side.')] });

        expect(shape.total).toEqual({ kind: 'partial', seconds: 900 });
        expect(shape.rows).toEqual([
            { kind: 'wait', stepNumber: 1, waits: [{ seconds: 180, offers: true, perRepeat: true, lineIndex: 0 }] },
        ]);
    });

    it('stays about when no wait repeats (mutant: partial for every wait)', () => {
        const steps = [step(1, 'Chill for 30 minutes.'), step(2, 'Roast 10 minutes.')];

        expect(jobShapeOf({ prepTimeMinutes: 10, steps }).total).toEqual({ kind: 'about', seconds: 3_000 });
    });
});

describe('jobShapeOf, a stored timer keeps what its line says (D9)', () => {
    const stored = (storedSeconds: number, ...lines: readonly string[]) =>
        jobShapeOf({ prepTimeMinutes: 10, steps: [{ stepNumber: 1, storedSeconds, lines }] });

    it('keeps the high end of a range, and counts the stored low end', () => {
        const shape = stored(1_200, 'Bake for 20–25 minutes.');

        expect(shape.rows).toStrictEqual([
            {
                kind: 'wait',
                stepNumber: 1,
                waits: [{ seconds: 1_200, highSeconds: 1_500, offers: true, lineIndex: 0 }],
            },
        ]);
        expect(shape.total).toEqual({ kind: 'about', seconds: 1_800 });
    });

    it('keeps the repeat, so the total is partial', () => {
        const shape = stored(120, 'Flip, 2 minutes each side.');

        expect(shape.rows).toStrictEqual([
            { kind: 'wait', stepNumber: 1, waits: [{ seconds: 120, offers: true, perRepeat: true, lineIndex: 0 }] },
        ]);
        expect(shape.total).toEqual({ kind: 'partial', seconds: 900 });
    });

    it('takes the range and the index from the line that says the stored time', () => {
        expect(stored(1_200, 'Chill 5 minutes.', 'Bake for 20-25 minutes.').rows).toStrictEqual([
            {
                kind: 'wait',
                stepNumber: 1,
                waits: [{ seconds: 1_200, highSeconds: 1_500, offers: true, lineIndex: 1 }],
            },
        ]);
    });

    it('keeps a stored time that no line says, and counts it in full', () => {
        const shape = stored(240, 'Fry 2 minutes each side.');

        expect(shape.rows).toStrictEqual([{ kind: 'wait', stepNumber: 1, waits: [{ seconds: 240, offers: true }] }]);
        expect(shape.total).toEqual({ kind: 'about', seconds: 900 });
    });

    it('takes no range, repeat or line for a time that two lines say', () => {
        const shape = stored(120, 'Fry 2 minutes each side.', 'Rest 2 to 3 minutes.');

        expect(shape.rows).toStrictEqual([{ kind: 'wait', stepNumber: 1, waits: [{ seconds: 120, offers: true }] }]);
        expect(shape.total).toEqual({ kind: 'about', seconds: 900 });
    });

    it('offers the same timer as before', () => {
        expect(offerSecondsOf({ storedSeconds: 1_200, line: 'Bake for 20–25 minutes.' })).toBe(1_200);
        expect(offerSecondsOf({ storedSeconds: 240, line: 'Fry 2 minutes each side.' })).toBe(240);
    });
});
