/**
 * The files of the reading, each with its one schema: what the counting script writes and what the reading and the
 * owner's page read. No line holds a title, a source text or a language: those come from the set by `recipeId`.
 */
import { z } from 'zod';

import { FAULT_KINDS } from './scoreReading.js';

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
export const plantSchema = z.strictObject({
    recipeId: z.string(),
    model: z.string(),
    steps: z.array(z.string()),
    kind: z.enum(FAULT_KINDS),
    where: z.string(),
});
