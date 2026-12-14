import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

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
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    it('keeps one file per writer kind and host under e2eLedger/<repoKey>, beside e2eGreen, never under localMaestro', () => {
        expect(ledgerFile(root, 'repoKey', 'mac', 'door')).toBe(join(root, 'e2eLedger', 'repoKey', 'mac.door.jsonl'));
        expect(ledgerFile(root, 'repoKey', 'mac', 'stories')).toBe(
            join(root, 'e2eLedger', 'repoKey', 'mac.stories.jsonl'),
        );
    });

    it('cannot climb out with a host name', () => {
        expect(dirname(ledgerFile(root, 'k', 'a/b', 'door'))).toBe(join(root, 'e2eLedger', 'k'));
        expect(dirname(ledgerFile(root, 'k', '../../etc', 'door'))).toBe(join(root, 'e2eLedger', 'k'));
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
        expect(() => appendLedger(file, { ...story('r1'), result: 'bogus' } as unknown as LedgerEvent)).toThrow();
        expect(() => readFileSync(file)).toThrow();
    });
});
