/**
 * The raw answers: one line for each attempt, so that every judgement can be made again without a call. A call that
 * was no attempt (throttled, refused, an outage) has no line.
 *
 * @pattern Content-addressed cache
 */
import { join } from 'node:path';

import { z } from 'zod';

import { appendJsonLine, readJsonLines } from './privateFolder.js';

/** The store's file in the private folder. */
export const ANSWERS_FILE = 'answers.jsonl';

const count = z.int().nonnegative();

const attemptSchema = z.strictObject({
    model: z.string(),
    /** The digest of the prompt's template: what the opening of the judging part is marked with. */
    templateDigest: z.string(),
    /** The digest of the whole prompt as sent: part of the key, so a repaired name asks again. */
    promptDigest: z.string(),
    settingsDigest: z.string(),
    recipeId: z.string(),
    attempt: z.int().positive(),
    answer: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('text'), text: z.string() }),
        z.strictObject({
            kind: z.literal('none'),
            why: z.string(),
            /** Our client's own message of an error that it could not place: it names the exception, nothing else. */
            unplaced: z.string().optional(),
        }),
    ]),
    /** `null` when the answer carried no readable count. */
    inputTokens: count.nullable(),
    outputTokens: count.nullable(),
    micros: count,
    milliseconds: count,
    /** A wait that the account's own limit caused, counted apart. */
    waitedMilliseconds: count,
    loggingChecked: z.string(),
    digests: z.strictObject({ set: z.string(), written: z.string(), cut: z.string(), names: z.string() }),
});

export type Attempt = z.infer<typeof attemptSchema>;

/** What an attempt is known by. */
export type AttemptKey = Pick<Attempt, 'model' | 'promptDigest' | 'settingsDigest' | 'recipeId' | 'attempt'>;

function keyOf({ model, promptDigest, settingsDigest, recipeId, attempt }: AttemptKey): string {
    return JSON.stringify([model, promptDigest, settingsDigest, recipeId, attempt]);
}

/** The store of one run. */
export interface AnswerStore {
    /** The numbers of the lines that did not read: a half line after a crash. */
    readonly unread: readonly number[];
    find(key: AttemptKey): Attempt | undefined;
    /** Every attempt, those of an older prompt too: what is counted and packed. */
    all(): readonly Attempt[];
    add(attempt: Attempt): void;
}

/** Names the lines that did not read: each is paid for again. @sideEffect Calls `print`. */
export function tellUnread({ unread }: AnswerStore, print: (line: string) => void): void {
    if (unread.length > 0) {
        print(`answer lines that do not read: ${unread.map(String).join(' ')}`);
    }
}

/** @sideEffect Reads the store file now, and writes to it on `add`. */
export function openStore(folder: string): AnswerStore {
    const path = join(folder, ANSWERS_FILE);
    const { rows, unread } = readJsonLines(path, attemptSchema);
    const byKey = new Map(rows.map((row) => [keyOf(row), row]));

    return {
        unread,
        find: (key) => byKey.get(keyOf(key)),
        all: () => [...byKey.values()],
        add(attempt) {
            // What the reader would refuse is never written: a line that does not read is paid for again.
            appendJsonLine(path, attemptSchema.parse(attempt));
            byKey.set(keyOf(attempt), attempt);
        },
    };
}
