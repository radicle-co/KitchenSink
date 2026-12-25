/**
 * Two runs can append to one ledger file at once, because every worktree of a repository shares it (`appendLedger`).
 * Two real processes write long lines into one file, released together, and every line must come back whole.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { parseLedger } from '../src/runLedger.js';

const PACKAGE_ROOT = resolve(import.meta.dirname, '..');
const WRITER = pathToFileURL(join(PACKAGE_ROOT, 'src/appendLedger.ts')).href;
const LINES_PER_WRITER = 400;

/**
 * The program of one writer: say ready, wait for the go on stdin, then append. Each line is a failed flow with its
 * texts at their byte caps, so it is long enough that a write of more than one piece could be split by the other writer.
 */
const writerProgram = (file: string, runId: string): string => `
    const { appendLedger } = await import(${JSON.stringify(WRITER)});
    process.stdout.write('ready\\n');
    await new Promise((done) => process.stdin.once('data', done));
    for (let index = 0; index < ${String(LINES_PER_WRITER)}; index += 1) {
        appendLedger(${JSON.stringify(file)}, {
            v: 1,
            ev: 'flow',
            runId: ${JSON.stringify(runId)},
            at: '2026-12-25T10:00:00.000Z',
            flow: 'recipes/flow' + index,
            seconds: 1,
            phases: Object.fromEntries(Array.from({ length: 16 }, (_, phase) => ['phase' + phase, 123456789.5])),
            outcome: 'failed',
            failureClass: 'unknown',
            firstFailedStep: 'x'.repeat(400),
            errorText: '\\u6f22'.repeat(500),
        });
    }
    process.stdin.destroy();
`;

/** Starts a writer and answers once it is ready, with a way to release it and to await its exit. */
function startWriter(file: string, runId: string) {
    const child = spawn(
        process.execPath,
        ['--import', 'tsx', '--input-type=module', '-e', writerProgram(file, runId)],
        { cwd: PACKAGE_ROOT, stdio: ['pipe', 'pipe', 'inherit'] },
    );
    const exit = new Promise<number | null>((done) => {
        child.on('close', done);
    });

    return new Promise<{ release: () => void; exit: Promise<number | null> }>((ready, failed) => {
        child.stdout.once('data', () => {
            ready({ release: () => child.stdin.write('go\n'), exit });
        });
        void exit.then((code) => {
            failed(new Error(`the writer ${runId} exited with ${String(code)} before it was ready`));
        });
    });
}

describe('appendLedger under two writers at once', () => {
    let root: string;

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'appendLedgerRace-'));
    });
    afterEach(() => {
        rmSync(root, { recursive: true, force: true });
    });

    it('keeps every line of both writers whole', async () => {
        const file = join(root, 'ledger.jsonl');
        const writers = await Promise.all([startWriter(file, 'first'), startWriter(file, 'second')]);

        for (const writer of writers) {
            writer.release();
        }

        expect(await Promise.all(writers.map((writer) => writer.exit))).toEqual([0, 0]);

        const parsed = parseLedger(readFileSync(file, 'utf8'));
        const written = parsed.events.map((event) => event.runId);

        expect(parsed.unreadable).toEqual([]);
        expect(written.filter((runId) => runId === 'first')).toHaveLength(LINES_PER_WRITER);
        expect(written.filter((runId) => runId === 'second')).toHaveLength(LINES_PER_WRITER);
    });
});
