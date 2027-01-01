/**
 * The files of the reading, each with its one schema: what the counting script writes and what the reading and the
 * owner's page read. No line holds a title, a source text or a language: those come from the set by `recipeId`.
 */
import { join } from 'node:path';

import { z } from 'zod';

import { everyLine } from './evaluationSet.js';
import { requireJson } from './privateFolder.js';
import { BakeOffRefusal } from './refusal.js';
import { CONTROL_KINDS, FAULT_KINDS } from './scoreReading.js';

const line = {
    recipeId: z.string(),
    /** A candidate's invocation id, or `hand` for a pair written by hand. */
    model: z.string(),
    attempt: z.int().positive(),
    /** Empty when the answer could not be read. */
    steps: z.array(z.string()),
};
/** The higher of the two wording measures, each over its limit. Missing when the text is too short to measure. */
const nearness = z.number().nonnegative().optional();

/** @returns The name of a reading, which becomes a folder and a file name, so it can lead nowhere else. Pure. */
export function requireReadingName(name: string): string {
    if (!/^[A-Za-z0-9-]+$/u.test(name)) {
        throw new BakeOffRefusal('the name of the reading takes letters, digits and hyphens');
    }

    return name;
}

export const JUDGED_FILE = 'judged.jsonl';
export const PAIRS_FILE = 'pairs.jsonl';
/** Steps written by hand from a recipe: a text of the set, so `delete` removes it. */
export const HAND_FILE = 'hand.jsonl';
export const PAGE_FILE = 'owner.html';
export const BUILT_FILE = 'owner.json';
export const KEY_FILE = 'key.json';
export const FIRST_FILE = 'first.json';
export const MISSED_FILE = 'missed.json';
export const RESULT_FILE = 'result.json';
export const PLANTS_FILE = /^plants-.*\.json$/u;
const plantsFile = (reading: string): string => `plants-${reading}.json`;
export const listFile = (list: 'choice' | 'owner'): string => `list-${list}.json`;

/** `judged.jsonl`: one line for each attempt that counts, the shown one or the refused ones. */
export const judgedSchema = z.discriminatedUnion('verdict', [
    z.strictObject({ ...line, verdict: z.literal('passed'), nearness }),
    z.strictObject({
        ...line,
        verdict: z.literal('refused'),
        why: z.enum(['facts', 'stepCount', 'wording', 'unreadable']),
        nearness,
    }),
]);

/** `pairs.jsonl`: the pairs that the limit table picked for a reader. */
export const pairSchema = z.strictObject(line);

/** `plants-<reading>.json`: a list of these. */
const plantSchema = z.strictObject({
    recipeId: z.string(),
    model: z.string(),
    steps: z.array(z.string()),
    /** A planted fault, or a control of a comparison. */
    kind: z.enum([...FAULT_KINDS, ...CONTROL_KINDS]),
    where: z.string(),
});

export const listSchema = z.strictObject({ ids: z.array(z.string()).min(1), digest: z.string() });

const faultReadingSchema = z.enum(['reading', 'refused', 'pairs']);

export const kindSchema = z.union([faultReadingSchema, z.literal('compare')]);

const keyItem = {
    label: z.string(),
    recipeId: z.string(),
    model: z.string(),
    attempt: z.int().positive().nullable(),
};

export const keySchema = z.discriminatedUnion('kind', [
    z.strictObject({
        kind: faultReadingSchema,
        items: z.array(z.strictObject({ ...keyItem, planted: z.enum(FAULT_KINDS).nullable() })),
    }),
    z.strictObject({
        kind: z.literal('compare'),
        items: z.array(
            z.strictObject({ ...keyItem, planted: z.enum(CONTROL_KINDS).nullable(), ours: z.enum(['A', 'B']) }),
        ),
    }),
]);

/** A reader's answer. The label takes no free text, so no refusal can print one. */
export const answerSchema = z.strictObject({
    label: z.string().regex(/^[0-9a-f]{6}-\d{3}$/u),
    answer: z.array(z.string()),
});

const resultName = { recipeId: z.string(), model: z.string(), attempt: z.int().positive().nullable() };

export const firstSchema = z.strictObject({
    answersDigest: z.string(),
    /** Set once a second reader has answered: only that file is scored from then on. */
    secondDigest: z.string().optional(),
    marked: z.array(z.strictObject({ ...resultName, answer: z.array(z.string()) })),
});

export const settledSchema = z.array(
    z.strictObject({ ...resultName, verdict: z.enum(['fault', 'none']), reason: z.string().min(1) }),
);

export const pageSchema = z.strictObject({ page: z.string(), ids: z.array(z.string()) });

export const ownerAnswersSchema = z.strictObject({
    page: z.string(),
    answers: z.array(z.strictObject({ id: z.string(), answer: z.string().optional(), note: z.string().optional() })),
});

/** @returns What one result is known by. Pure. */
export const resultKeyOf = ({
    recipeId,
    model,
    attempt,
}: Omit<Line, 'attempt'> & { readonly attempt?: number | null }) => JSON.stringify([recipeId, model, attempt]);

interface Line {
    readonly recipeId: string;
    readonly model: string;
    readonly attempt?: number;
}

/** A second line for one result would be read as a second result, and the page would show the last. */
function once<T extends Line>(lines: readonly T[], file: string): readonly T[] {
    const seen = new Set<string>();

    for (const { recipeId, model, attempt } of lines) {
        const key = resultKeyOf({ recipeId, model, attempt });

        if (seen.has(key)) {
            throw new BakeOffRefusal(`${file}: ${recipeId} ${model} stands twice`);
        }

        seen.add(key);
    }

    return lines;
}

export const readJudged = (folder: string): readonly z.output<typeof judgedSchema>[] =>
    once(everyLine(folder, JUDGED_FILE, judgedSchema), JUDGED_FILE);

export const readPairs = (folder: string): readonly z.output<typeof pairSchema>[] =>
    once(everyLine(folder, PAIRS_FILE, pairSchema), PAIRS_FILE);

export function readPlants(folder: string, reading: string): readonly z.output<typeof plantSchema>[] {
    const file = plantsFile(reading);

    return once(requireJson(join(folder, file), z.array(plantSchema), file), file);
}
