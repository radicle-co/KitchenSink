/**
 * The shape of the job before step 1: the total, the prep and one row per step or run of steps.
 *
 * DESIGN PATTERN: Specification (`jobShapeOf` decides every wait, the form of the total and the rows from the one
 * reading {@link stepWaitsOf}), and a discriminated union for the rows and the total. `rowOf` reads the step class with
 * a switch that returns from every arm, so a new class fails to compile there. The total is built by plain branches.
 */
import { stepWaitsOf, type StepWaitsInput, type Wait } from './duration.js';
import { sourceLineOf } from './sourceLine.js';

/** The rounding step of the total: it goes up to the next 5 minutes. */
const TOTAL_STEP_SECONDS = 300;

/** A step as the job shape reads it: its number, its stored timer and its lines. */
export interface JobStepInput extends StepWaitsInput {
    /** The recipe's number for the step. A step with no text is not in the list, so it is not the position. */
    readonly stepNumber: number;
}

/** The input to {@link jobShapeOf}. */
export interface JobShapeInput {
    /** The recipe's prep time. 0, below 0, absent or not a number mean no prep. */
    readonly prepTimeMinutes?: number | undefined;
    /** The cooking steps, in order. */
    readonly steps: readonly JobStepInput[];
}

/** One row of the job: a step with waits, a run of steps with no time, or a step the reader cannot read. */
export type JobRow =
    | { readonly kind: 'wait'; readonly stepNumber: number; readonly waits: readonly Wait[] }
    | { readonly kind: 'untimed'; readonly fromStep: number; readonly toStep: number }
    | { readonly kind: 'readStep'; readonly stepNumber: number };

/**
 * The total. `about` counts a wait for every step. `partial` leaves some step out. `noPrep` has waits but no prep, so
 * it gives no total. `noTimes` has neither prep nor a wait.
 */
export type JobTotal =
    | { readonly kind: 'about'; readonly seconds: number }
    | { readonly kind: 'partial'; readonly seconds: number }
    | { readonly kind: 'noPrep' }
    | { readonly kind: 'noTimes' };

/** The job: the prep, the total and the rows. */
export interface JobShape {
    /** The prep in seconds, or `undefined` for no prep. */
    readonly prepSeconds: number | undefined;
    readonly total: JobTotal;
    readonly rows: readonly JobRow[];
}

/** What one step is to the job, with the waits it counts. */
type StepClass =
    | { readonly kind: 'wait'; readonly waits: readonly Wait[] }
    | { readonly kind: 'untimed' }
    | { readonly kind: 'readStep' };

/** The wait of a stored timer: its own seconds, and the range, repeat and line of the one line that says them. */
const storedWaitOf = (lines: readonly string[], seconds: number): Wait => {
    const source = sourceLineOf({ lines, timerSeconds: seconds, lineIndex: null });

    if (source === undefined) {
        return { seconds, offers: true };
    }

    const { highSeconds, perRepeat } = source.reading;

    return {
        seconds,
        offers: true,
        lineIndex: source.index,
        ...(highSeconds === undefined ? {} : { highSeconds }),
        ...(perRepeat === undefined ? {} : { perRepeat }),
    };
};

const classOf = (step: JobStepInput): StepClass => {
    const reading = stepWaitsOf(step);

    if (reading.kind === 'stored') {
        return { kind: 'wait', waits: [storedWaitOf(step.lines, reading.seconds)] };
    }

    if (reading.unread) {
        return { kind: 'readStep' };
    }

    return reading.waits.length > 0 ? { kind: 'wait', waits: reading.waits } : { kind: 'untimed' };
};

const prepSecondsOf = (prepTimeMinutes: number | undefined): number | undefined =>
    prepTimeMinutes !== undefined && Number.isFinite(prepTimeMinutes) && prepTimeMinutes > 0
        ? Math.round(prepTimeMinutes * 60)
        : undefined;

const roundedUp = (seconds: number): number => Math.ceil(seconds / TOTAL_STEP_SECONDS) * TOTAL_STEP_SECONDS;

/** A step with its class, so the number and the class cannot drift apart. */
interface ClassedStep {
    readonly stepNumber: number;
    readonly cls: StepClass;
}

/** One step as its own row. A switch with a return in every arm, so a new step class fails to compile. */
const rowOf = ({ stepNumber, cls }: ClassedStep): JobRow => {
    switch (cls.kind) {
        case 'wait':
            return { kind: 'wait', stepNumber, waits: cls.waits };
        case 'readStep':
            return { kind: 'readStep', stepNumber };
        case 'untimed':
            return { kind: 'untimed', fromStep: stepNumber, toStep: stepNumber };
    }
};

/** Run consecutive untimed rows together: the run starts at the first and ends at the last. */
const groupUntimed = (rows: readonly JobRow[]): readonly JobRow[] =>
    rows.reduce<JobRow[]>((grouped, row) => {
        const last = grouped.at(-1);

        if (row.kind === 'untimed' && last?.kind === 'untimed') {
            grouped[grouped.length - 1] = { kind: 'untimed', fromStep: last.fromStep, toStep: row.toStep };
        } else {
            grouped.push(row);
        }

        return grouped;
    }, []);

/**
 * The shape of the job: what the cook sees before step 1.
 *
 * @param input - The prep time and the steps.
 * @returns The prep, the total and the rows. The total is the prep plus the low end of every counted wait, rounded up
 *   to 5 minutes, and it never reads the recipe's own total-time field. The total is `partial` when a counted wait
 *   repeats ("10 minutes each side"), because the step takes it more than once. A step with a time the reader cannot
 *   read counts nothing, and a time over `MAX_TIMER_MS` is a wait that counts and offers no timer. Pure.
 */
export function jobShapeOf(input: JobShapeInput): JobShape {
    const classed = input.steps.map((step) => ({ stepNumber: step.stepNumber, cls: classOf(step) }));
    const classes = classed.map(({ cls }) => cls);
    const prepSeconds = prepSecondsOf(input.prepTimeMinutes);
    const counted = classes.flatMap((cls) => (cls.kind === 'wait' ? cls.waits : []));
    const rows = groupUntimed(classed.map(rowOf));

    if (prepSeconds === undefined) {
        return { prepSeconds, total: counted.length > 0 ? { kind: 'noPrep' } : { kind: 'noTimes' }, rows };
    }

    const seconds = roundedUp(counted.reduce((sum, wait) => sum + wait.seconds, prepSeconds));
    // A wait that repeats ("10 minutes each side") is counted once, at its low end, so the sum is short: never `about`.
    const exact = !counted.some((wait) => wait.perRepeat === true);
    const every = classes.length > 0 && classes.every((cls) => cls.kind === 'wait');

    return { prepSeconds, total: { kind: every && exact ? 'about' : 'partial', seconds }, rows };
}
