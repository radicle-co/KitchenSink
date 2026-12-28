import { basename } from 'node:path';
import { describe, expect, it } from 'vitest';

import { isLedgerFileOf, ledgerFile } from '../src/appendLedger.js';

describe('ledgerFile', () => {
    it('keeps the dots of a host name, so two Macs named name.local stay apart from name', () => {
        expect(basename(ledgerFile('/state', 'repo', 'mac.local', 'door'))).toBe('mac.local.door.jsonl');
    });
});

describe('isLedgerFileOf: the writer a ledger file is named for', () => {
    it.each(['door', 'stories'] as const)(
        'knows the file ledgerFile builds for %s, and no other writer’s',
        (writer) => {
            const file = ledgerFile('/state', 'repo', 'host.door', writer);

            expect(isLedgerFileOf(file, writer)).toBe(true);
            expect(isLedgerFileOf(file, writer === 'door' ? 'stories' : 'door')).toBe(false);
        },
    );
});
