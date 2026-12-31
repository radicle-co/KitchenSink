/**
 * The money of the test: a file in the private folder, one line for each event, only ever added to. A call is
 * reserved at its worst case before it goes out and settled after it.
 *
 * @pattern Event-sourced ledger with reserve-then-settle
 */
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { z } from 'zod';

import { MICROS_PER_DOLLAR } from '@kitchensink/recipe-core/spend/spend-arithmetic';

import { ANSWERS_FILE } from './answerStore.js';
import { appendJsonLine, readJsonLines, type JsonLines } from './privateFolder.js';
import { BakeOffRefusal } from './refusal.js';

/** The most that all runs together may cost. Only the owner can raise it. */
const CEILING_DOLLARS = 25;

const micros = z.int().nonnegative();
const lineSchema = z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('opened'), alreadySpentMicros: micros }),
    z.strictObject({ type: z.literal('reserved'), id: z.string(), micros }),
    z.strictObject({ type: z.literal('settled'), id: z.string(), micros }),
    z.strictObject({ type: z.literal('released'), id: z.string() }),
]);
type LedgerLine = z.infer<typeof lineSchema>;

/**
 * What is spent: every settled amount, every reservation that was never settled, and every line that does not read,
 * at the larger of the largest reservation and the worst case of the call about to be made. A torn settlement so
 * counts twice, never too little. Pure.
 */
function spentIn({ rows, unread }: JsonLines<LedgerLine>, nextWorstCaseMicros: number): number {
    const reserved = new Map<string, number>();
    let spent = 0;
    let largest = nextWorstCaseMicros;

    for (const line of rows) {
        switch (line.type) {
            case 'opened':
                spent += line.alreadySpentMicros;
                break;
            case 'reserved':
                reserved.set(line.id, line.micros);
                largest = Math.max(largest, line.micros);
                break;
            case 'settled':
                reserved.delete(line.id);
                spent += line.micros;
                break;
            case 'released':
                reserved.delete(line.id);
                break;
        }
    }

    const open = [...reserved.values()].reduce((sum, amount) => sum + amount, 0);

    return spent + open + unread.length * largest;
}

/** The money keeper of one run. */
export interface SpendLedger {
    /** Lines that did not read when the ledger was opened. */
    readonly tornLines: number;
    spentMicros: (nextWorstCaseMicros: number) => number;
    reserve: (worstCaseMicros: number) => string;
    settle: (id: string, actualMicros: number) => void;
    release: (id: string) => void;
}

/** How a run opens the ledger. */
interface LedgerStart {
    readonly newLedger: boolean;
    readonly alreadySpentMicros?: number | undefined;
}

function create(path: string, folder: string, start: LedgerStart): void {
    if (!start.newLedger) {
        throw new BakeOffRefusal('there is no ledger here; a new one needs --new-ledger');
    }

    if (start.alreadySpentMicros === undefined) {
        throw new BakeOffRefusal('a new ledger needs --already-spent');
    }

    const answers = join(folder, ANSWERS_FILE);

    if (existsSync(answers) && statSync(answers).size > 0) {
        throw new BakeOffRefusal('there are answers here and no ledger beside them');
    }

    appendJsonLine(path, { type: 'opened', alreadySpentMicros: start.alreadySpentMicros });
}

/**
 * @throws {BakeOffRefusal} When the ledger may not be made or its first line does not read.
 * @sideEffect Reads and writes the ledger file.
 */
export function openLedger(folder: string, start: LedgerStart): SpendLedger {
    const path = join(folder, 'ledger.jsonl');

    if (!existsSync(path)) {
        create(path, folder, start);
    } else if (start.newLedger || start.alreadySpentMicros !== undefined) {
        throw new BakeOffRefusal('there is a ledger here already: no --new-ledger and no --already-spent');
    }

    // Checked at every read: a ledger that is gone or emptied during a run must not read as nothing spent.
    const read = () => {
        const lines = readJsonLines(path, lineSchema);

        if (lines.rows.at(0)?.type !== 'opened' || lines.unread.includes(1)) {
            throw new BakeOffRefusal('the first line of the ledger does not read');
        }

        return lines;
    };

    const opened = read();

    const add = (line: LedgerLine): void => {
        appendJsonLine(path, line);
    };

    return {
        tornLines: opened.unread.length,
        spentMicros: (next) => spentIn(read(), next),
        reserve(amount) {
            const id = randomUUID();

            add({ type: 'reserved', id, micros: amount });

            return id;
        },
        settle(id, amount) {
            add({ type: 'settled', id, micros: amount });
        },
        release(id) {
            add({ type: 'released', id });
        },
    };
}

/** @returns A written amount of dollars in micro-dollars. Pure. */
export function parseDollars(text: string): number {
    if (!/^\d+(\.\d{1,6})?$/.test(text)) {
        throw new BakeOffRefusal('an amount of dollars is digits with at most six decimals');
    }

    return Math.round(Number(text) * MICROS_PER_DOLLAR);
}

/** @returns The `--limit-dollars` value in micro-dollars: above 0 and at most {@link CEILING_DOLLARS}. Pure. */
export function parseLimit(text: string): number {
    const limit = parseDollars(text);

    if (limit === 0 || limit > CEILING_DOLLARS * MICROS_PER_DOLLAR) {
        throw new BakeOffRefusal(`the limit is above 0 and at most ${String(CEILING_DOLLARS)} dollars`);
    }

    return limit;
}

/** Whether a cost, added to what is spent, stays under the limit; reaching it does not. Pure. */
export function staysUnder(spentMicros: number, costMicros: number, limitMicros: number): boolean {
    return spentMicros + costMicros < limitMicros;
}

/**
 * Before the first paid call: may everything that is asked be paid for, if every call runs to its worst case?
 *
 * @returns The worst case of all of it, to be printed.
 * @throws {BakeOffRefusal} When it does not stay under the limit.
 * @sideEffect Reads the ledger file.
 */
export function assertAffordable(ledger: SpendLedger, limitMicros: number, worstCases: readonly number[]): number {
    const total = worstCases.reduce((sum, amount) => sum + amount, 0);
    const spent = ledger.spentMicros(Math.max(0, ...worstCases));

    if (!staysUnder(spent, total, limitMicros)) {
        throw new BakeOffRefusal(
            `micro-dollars: ${String(spent)} spent and ${String(total)} at worst do not stay under ${String(limitMicros)}`,
        );
    }

    return total;
}

/**
 * One run counts at a time. A lock that a crash left is removed by hand.
 *
 * @returns The release.
 * @throws {BakeOffRefusal} When the lock is there, naming the process that made it.
 * @sideEffect Creates and removes the lock file.
 */
export function acquireRunLock(folder: string): () => void {
    const path = join(folder, 'run.lock');

    try {
        writeFileSync(path, String(process.pid), { flag: 'wx', mode: 0o600 });
    } catch (error) {
        if (!existsSync(path)) {
            throw error;
        }

        throw new BakeOffRefusal(
            `run.lock is held by process ${readFileSync(path, 'utf8')}; remove it if that is gone`,
        );
    }

    let held = true;

    // Once: a second call must not remove the lock that another run made since.
    return () => {
        if (held) {
            held = false;
            unlinkSync(path);
        }
    };
}
