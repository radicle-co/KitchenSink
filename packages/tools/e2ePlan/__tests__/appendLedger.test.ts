import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { appendLedger, ledgerFile } from '../src/appendLedger.js';
import { parseLedger, type LedgerEvent } from '../src/runLedger.js';

const story = (runId: string): LedgerEvent => ({
    v: 1,
    ev: 'story',
    runId,
    story: 's',
    result: 'passed',
    at: '2026-12-14T10:00:00.000Z',
});

describe('appendLedger', () => {
    let root: string;

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'appendLedger-'));
    });
    afterEach(() => {
        rmSync(root, { recursive: true, force: true });
    });

    it('makes the ledger folder private to its owner', () => {
        // mutant: the folder mode widened to 0o777
        const file = ledgerFile(root, 'repoKey', 'mac', 'door');

        appendLedger(file, story('r1'));

        expect(statSync(dirname(file)).mode & 0o077).toBe(0);
    });

    it('keeps one file per writer kind and host under e2eLedger/<repoKey>, beside e2eGreen, never under localMaestro', () => {
        expect(ledgerFile(root, 'repoKey', 'mac', 'door')).toBe(join(root, 'e2eLedger', 'repoKey', 'mac.door.jsonl'));
        expect(ledgerFile(root, 'repoKey', 'mac', 'stories')).toBe(
            join(root, 'e2eLedger', 'repoKey', 'mac.stories.jsonl'),
        );
    });

    it('never makes a hidden file of a host that starts with a dot', () => {
        const name = basename(ledgerFile(root, 'k', '.hidden', 'door'));

        expect(name.startsWith('.')).toBe(false);
        expect(name).toBe('%2Ehidden.door.jsonl');
    });

    it('cannot climb out with a host name', () => {
        expect(dirname(ledgerFile(root, 'k', 'a/b', 'door'))).toBe(join(root, 'e2eLedger', 'k'));
        expect(dirname(ledgerFile(root, 'k', '../../etc', 'door'))).toBe(join(root, 'e2eLedger', 'k'));
    });

    it('starts a new line after a torn tail, so the fragment cannot swallow the next event', () => {
        const file = ledgerFile(root, 'k', 'h', 'door');

        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, `${JSON.stringify(story('r0'))}\n{"v":1,"ev":"sto`);
        appendLedger(file, story('r1'));

        const parsed = parseLedger(readFileSync(file, 'utf8'));

        expect(parsed.events.map((event) => event.runId)).toEqual(['r0', 'r1']);
        expect(parsed.unreadable).toEqual([{ line: 2 }]);
    });

    it('adds no blank line when the file already ends in a newline', () => {
        const file = ledgerFile(root, 'k', 'h', 'door');

        appendLedger(file, story('r1'));
        appendLedger(file, story('r2'));

        expect(
            readFileSync(file, 'utf8')
                .split('\n')
                .filter((line) => line === ''),
        ).toHaveLength(1);
    });

    it('creates the folder, appends line after line, and the file reads back', () => {
        const file = ledgerFile(root, 'k', 'h', 'door');
        appendLedger(file, story('r1'));
        appendLedger(file, story('r2'));
        expect(parseLedger(readFileSync(file, 'utf8')).events.map((event) => event.runId)).toEqual(['r1', 'r2']);
        expect(statSync(file).mode & 0o077).toBe(0);
    });

    it('writes nothing for an event that does not fit the schema', () => {
        const file = ledgerFile(root, 'k', 'h', 'door');
        expect(() => {
            appendLedger(file, { ...story('r1'), result: 'bogus' } as unknown as LedgerEvent);
        }).toThrow();
        expect(() => readFileSync(file)).toThrow();
    });
});
