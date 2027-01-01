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
import { scoreFirst, scoreSecond, type ReadingKind, type ResultName } from './scoreReading.js';

type Print = (line: string) => void;

interface Options {
    readonly answers?: string;
    readonly settled?: string;
}

const countLines = (counts: Record<string, number>): string[] =>
    Object.entries(counts).map(([word, count]) => `${word}: ${String(count)}`);

const lineOf = ({ recipeId, model, attempt }: ResultName): string =>
    [recipeId, model, ...(attempt === null ? [] : [String(attempt)])].join(' ');

function scoreFirstReader(_: Options, digest: string, scored: Scored, print: Print): void {
    const { target, kind, items, answers } = scored;
    const outcome = scoreFirst(kind, items, answers);

    if (outcome.kind === 'missed') {
        writeJson(join(target, MISSED_FILE), outcome.missed);
        writeJson(join(target, FIRST_FILE), { answersDigest: digest, marked: outcome.marked });
        print('The reading does not count.');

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

function scoreSecondReader(options: Options, digest: string, scored: Scored, print: Print): void {
    const { target, items, answers } = scored;
    const firstPath = join(target, FIRST_FILE);
    const first = requireJson(firstPath, firstSchema, FIRST_FILE);

    if (first.answersDigest === digest) {
        throw new BakeOffRefusal('these are the same answers: a second reading needs a fresh reader');
    }

    if (first.secondDigest !== undefined && first.secondDigest !== digest) {
        throw new BakeOffRefusal('the second reader has answered: no third one');
    }

    const settled =
        options.settled === undefined ? [] : requireJson(options.settled, settledSchema, 'the settled marks');
    const outcome = scoreSecond(items, answers, first.marked, settled);

    if (outcome.kind === 'missedAgain') {
        writeJson(join(target, RESULT_FILE), outcome);
        print('The reading does not count. The second reader missed one too: po hears it.');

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
            ...outcome.faults.map((result) => `fault: ${lineOf(result)}`),
            outcome.clean ? 'clean' : 'not clean',
        ].join('\n'),
    );
}

interface Scored {
    readonly target: string;
    readonly kind: ReadingKind;
    readonly items: z.output<typeof keySchema>['items'];
    readonly answers: readonly z.output<typeof answerSchema>[];
}

/** @sideEffect Reads the key and the answers, and writes what the reading found. */
export function score(target: string, options: Options, print: Print): void {
    if (existsSync(join(target, RESULT_FILE))) {
        throw new BakeOffRefusal('this pack is read already');
    }

    const { kind, items } = requireJson(join(target, KEY_FILE), keySchema, KEY_FILE);
    const path = options.answers;

    if (path === undefined) {
        throw new BakeOffRefusal('--answers is missing');
    }

    const answers = everyLine(dirname(path), basename(path), answerSchema);
    const reader = existsSync(join(target, FIRST_FILE)) ? scoreSecondReader : scoreFirstReader;

    reader(options, sha256Hex(readFileSync(path)), { target, kind, items, answers }, print);
}
