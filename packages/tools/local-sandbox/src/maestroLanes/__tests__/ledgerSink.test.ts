import type { LedgerEvent } from '@kitchensink/e2e-plan/runLedger';
import { describe, expect, it } from 'vitest';

import { ledgerSink } from '../ledgerSink.js';

const EVENT: LedgerEvent = {
    v: 1,
    ev: 'loadWait',
    runId: 'r-1',
    at: '2026-12-25T10:00:00.000Z',
    from: 'lock',
    seconds: 5,
    host: 'h',
};

describe('ledgerSink', () => {
    it('appends the event to its file and says nothing', () => {
        const written: [string, LedgerEvent][] = [];
        const lines: string[] = [];

        ledgerSink(
            '/x/ledger.jsonl',
            (file, event) => written.push([file, event]),
            (line) => lines.push(line),
        )(EVENT);

        expect(written).toEqual([['/x/ledger.jsonl', EVENT]]);
        expect(lines).toEqual([]);
    });

    it('logs a failed append with its cause and never throws, so a ledger never changes a run', () => {
        const lines: string[] = [];
        const sink = ledgerSink(
            '/x/ledger.jsonl',
            () => {
                throw new Error('disk full');
            },
            (line) => lines.push(line),
        );

        expect(() => {
            sink(EVENT);
        }).not.toThrow();
        expect(lines).toEqual(['the run ledger was not written: disk full']);
    });
});
