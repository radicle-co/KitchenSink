/**
 * Score one reader's answers, the first reader or the second. It prints ids and counts, never a text.
 */
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import type { z } from 'zod';

import { sha256Hex } from './digest.js';
import { everyLine } from './evaluationSet.js';
import { requireJson, writeJson } from './privateFolder.js';
import {
    answerSchema,
    FIRST_FILE,
    firstSchema,
    KEY_FILE,
    keySchema,
    MISSED_FILE,
    RESULT_FILE,
    settledSchema,
} from './readingFiles.js';
import { BakeOffRefusal } from './refusal.js';
import { scoreComparison, type ComparisonItem } from './scoreComparison.js';
import {
    scoreFirst,
    scoreSecond,
    type Answer,
    type FaultReadingKind,
    type KeyItem,
    type ResultName,
} from './scoreReading.js';

type Print = (line: string) => void;

const DOES_NOT_COUNT = 'The reading does not count.';
const MISSED_AGAIN = `${DOES_NOT_COUNT} The second reader missed one too: tell the product owner.`;

interface Options {
    readonly answers?: string;
    readonly settled?: string;
}

const countLines = (counts: Record<string, number>): string[] =>
    Object.entries(counts).map(([word, count]) => `${word}: ${String(count)}`);

const lineOf = ({ recipeId, model, attempt }: ResultName): string =>
    [recipeId, model, ...(attempt === null ? [] : [String(attempt)])].join(' ');

function scoreFirstReader(digest: string, scored: Scored, print: Print): void {
    const { target, kind, items, answers } = scored;
    const outcome = scoreFirst(kind, items, answers);

    if (outcome.kind === 'missed') {
        writeJson(join(target, MISSED_FILE), outcome.missed);
        writeJson(join(target, FIRST_FILE), { answersDigest: digest, marked: outcome.marked });
        print(DOES_NOT_COUNT);

        if (outcome.marked.length > 0) {
            print('Real results are marked too: each one is settled after the second reading.');
        }

        return;
    }

    writeJson(join(target, RESULT_FILE), outcome);

    const named = kind === 'refused' ? 'honest' : 'marked';
    const marked = outcome.marked.map((mark) => `${named}: ${lineOf(mark)} ${mark.answer.join(', ')}`);

    print([...countLines(outcome.counts), ...marked].join('\n'));
}

/**
 * @throws {BakeOffRefusal} When these are no fresh reader's answers, or a second one has answered already.
 * @sideEffect Reads the first reading.
 */
function requireSecondReader(firstPath: string, digest: string): z.output<typeof firstSchema> {
    const first = requireJson(firstPath, firstSchema, FIRST_FILE);

    if (first.answersDigest === digest) {
        throw new BakeOffRefusal('these are the same answers: a second reading needs a fresh reader');
    }

    if (first.secondDigest !== undefined && first.secondDigest !== digest) {
        throw new BakeOffRefusal('the second reader has answered: no third one');
    }

    return first;
}

/** @sideEffect Reads and writes the reading's files, and prints. */
function scoreSecondReader(digest: string, scored: Scored, print: Print, options: Options): void {
    const { target, items, answers } = scored;
    const firstPath = join(target, FIRST_FILE);
    const first = requireSecondReader(firstPath, digest);

    const settled =
        options.settled === undefined ? [] : requireJson(options.settled, settledSchema, 'the settled marks');
    const outcome = scoreSecond(items, answers, first.marked, settled);

    if (outcome.kind === 'missedAgain') {
        writeJson(join(target, RESULT_FILE), outcome);
        print(MISSED_AGAIN);

        return;
    }

    writeJson(firstPath, { ...first, secondDigest: digest });

    // With a mark still open, nothing is final: the same answers are scored again once each mark is settled.
    if (outcome.open.length === 0) {
        writeJson(join(target, RESULT_FILE), outcome);
    }

    print(
        [
            ...countLines(outcome.counts),
            'readers: 2',
            ...outcome.open.map((result) => `open: ${lineOf(result)}`),
            ...outcome.faults.map((fault) => `fault: ${lineOf(fault)} ${fault.answer.join(', ')}`),
            outcome.clean ? 'clean' : 'not clean',
        ].join('\n'),
    );
}

/**
 * A comparison has no marks to settle, so its first reading keeps none.
 *
 * @sideEffect Reads and writes the reading's files, and prints.
 */
function scoreComparisonReader(digest: string, scored: Compared, print: Print): void {
    const { target, items, answers } = scored;
    const firstPath = join(target, FIRST_FILE);
    const first = existsSync(firstPath) ? requireSecondReader(firstPath, digest) : undefined;
    const outcome = scoreComparison(items, answers);

    if (outcome.kind === 'missed' && first === undefined) {
        writeJson(join(target, MISSED_FILE), outcome.missed);
        writeJson(firstPath, { answersDigest: digest, marked: [] });
        print(DOES_NOT_COUNT);

        return;
    }

    if (first !== undefined) {
        writeJson(firstPath, { ...first, secondDigest: digest });
    }

    writeJson(join(target, RESULT_FILE), outcome);

    if (outcome.kind === 'missed') {
        print(MISSED_AGAIN);

        return;
    }

    const { easier, same, harder, notes } = outcome;

    print([...countLines({ easier, same, harder }), ...notes].join('\n'));
}

interface Scored {
    readonly target: string;
    readonly kind: FaultReadingKind;
    readonly items: readonly KeyItem[];
    readonly answers: readonly Answer[];
}

interface Compared {
    readonly target: string;
    readonly items: readonly ComparisonItem[];
    readonly answers: readonly Answer[];
}

/** @sideEffect Reads the key and the answers, and writes what the reading found. */
export function score(target: string, options: Options, print: Print): void {
    if (existsSync(join(target, RESULT_FILE))) {
        throw new BakeOffRefusal('this pack is read already');
    }

    const key = requireJson(join(target, KEY_FILE), keySchema, KEY_FILE);
    const path = options.answers;

    if (path === undefined) {
        throw new BakeOffRefusal('--answers is missing');
    }

    const answers = everyLine(dirname(path), basename(path), answerSchema);
    const digest = sha256Hex(readFileSync(path));

    if (key.kind === 'compare') {
        scoreComparisonReader(digest, { target, items: key.items, answers }, print);

        return;
    }

    const reader = existsSync(join(target, FIRST_FILE)) ? scoreSecondReader : scoreFirstReader;

    reader(digest, { target, kind: key.kind, items: key.items, answers }, print, options);
}
