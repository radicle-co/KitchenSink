/**
 * The writer's answer, read as data. Nothing is guessed or repaired. White space at the ends and one code fence
 * around the whole answer are taken off, and every check runs on what stands between.
 *
 * The answer is one JSON object, `{ "steps": [{ "text": "…", "covers": [0] }] }`, where `covers` names the source
 * steps that a written step stands for, counted from 0.
 *
 * The reasons for a refusal:
 * - `unsafeText`: a direction control, or a step that holds an address or a control character;
 * - `outsideList`: a good answer with something beside it, such as prose or a field nobody asked for;
 * - `unreadable`: longer than any answer can be, not JSON, or not the shape asked for;
 * - `overCap`: more steps than the source can give;
 * - `badCovers`: a step names a source step that does not exist, or a source step is in no `covers`.
 *
 * @pattern Parser
 */
import { z } from 'zod';

import { unfence } from '../unfence.js';
import { holdsAddress } from './holdsAddress.js';
import { holdsControlCharacter, holdsDirectionControl, withoutInvisible } from './invisibleCharacters.js';
import { stepCountRange } from './stepCountRange.js';

/** The most text one written step may hold. */
const MAX_STEP_CHARS = 2_000;

/** The longest answer that is read at all: room for 80 full steps written without escapes, and a bound on the work. */
const MAX_ANSWER_CHARS = 200_000;

/** The most steps an answer may hold, however long the source is. */
const MAX_STEPS = 80;

const stepSchema = z.strictObject({
    text: z
        .string()
        .max(MAX_STEP_CHARS)
        // A step a person can read: some letter or digit that shows.
        .refine((text) => /[\p{L}\p{N}]/u.test(withoutInvisible(text))),
    covers: z.array(z.int()).min(1),
});

const answerSchema = z.strictObject({ steps: z.array(stepSchema) });

/** Why an answer was refused. */
export type AnswerRefusal = 'unreadable' | 'outsideList' | 'overCap' | 'badCovers' | 'unsafeText';

/** One written step: its text, and the source steps that it stands for, counted from 0. */
export type WrittenStep = z.infer<typeof stepSchema>;

/** A readable answer, or the reason it was refused. */
export type StepAnswer =
    | { readonly ok: true; readonly steps: readonly WrittenStep[] }
    | { readonly ok: false; readonly refused: AnswerRefusal };

/** The value that the text holds as JSON, or `undefined` when it is not JSON. Pure. */
function readJson(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
}

/** Whether a text that is not JSON holds a good answer between its first `{` and its last `}`. Pure. */
function wrapsAnswer(text: string): boolean {
    const inside = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);

    return answerSchema.safeParse(readJson(inside)).success;
}

/** How many steps the answer holds, before any of them is read. Pure. */
function stepCount(json: unknown): number {
    return typeof json === 'object' && json !== null && 'steps' in json && Array.isArray(json.steps)
        ? json.steps.length
        : 0;
}

/** Whether every `covers` entry names a source step and every source step is named. Pure. */
function coversEverySource(covers: readonly number[], sourceStepCount: number): boolean {
    return (
        covers.every((source) => source >= 0 && source < sourceStepCount) && new Set(covers).size === sourceStepCount
    );
}

/**
 * Read the writer's answer. With a repeated key JSON keeps the last value, and only that one is read and checked.
 *
 * @param raw - The model's reply, as it came.
 * @param sourceStepCount - How many source steps with text the writer was given: a whole number from 1.
 * @returns The steps with their text unchanged, or the first reason to refuse them. Pure.
 * @throws {RangeError} When `sourceStepCount` is not a whole number from 1.
 */
export function parseStepAnswer(raw: string, sourceStepCount: number): StepAnswer {
    if (!Number.isInteger(sourceStepCount) || sourceStepCount < 1) {
        throw new RangeError('sourceStepCount must be a whole number from 1');
    }

    const refuse = (refused: AnswerRefusal): StepAnswer => ({ ok: false, refused });

    if (raw.length > MAX_ANSWER_CHARS) {
        return refuse('unreadable');
    }

    if (holdsDirectionControl(raw)) {
        return refuse('unsafeText');
    }

    const json = readJson(unfence(raw.trim()));

    if (json === undefined) {
        return refuse(wrapsAnswer(raw) ? 'outsideList' : 'unreadable');
    }

    if (stepCount(json) > Math.min(stepCountRange(sourceStepCount).most, MAX_STEPS)) {
        return refuse('overCap');
    }

    const parsed = answerSchema.safeParse(json);

    if (!parsed.success) {
        const onlyUnknownFields = parsed.error.issues.every((issue) => issue.code === 'unrecognized_keys');

        return refuse(onlyUnknownFields ? 'outsideList' : 'unreadable');
    }

    const { steps } = parsed.data;

    if (
        !coversEverySource(
            steps.flatMap((step) => step.covers),
            sourceStepCount,
        )
    ) {
        return refuse('badCovers');
    }

    // Again on the decoded text: a control can arrive as an escape, which the raw answer does not show.
    if (steps.some(({ text }) => holdsDirectionControl(text) || holdsControlCharacter(text) || holdsAddress(text))) {
        return refuse('unsafeText');
    }

    return { ok: true, steps };
}
