// @vitest-environment node
/**
 * Only the device door writes the door's ledger file. A run on main is what a PR's failure is matched against, and the
 * door refuses a dirty tree while another writer does not, so a second writer of `door` would let an unchecked tree
 * speak for main (ADR-0113).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { doorLedgerWrites } from './doorLedgerWriters.js';
import { REPO_ROOT } from './roleSplitSources.js';
import { parse } from './serviceSources.js';

const DOOR = 'packages/tools/local-sandbox/bin/maestroLanes.ts';
const writesIn = (contents: string): number => doorLedgerWrites(parse({ file: 'a.ts', contents })).length;

/** Every tracked program source that is not a test and that names the ledger module. */
const sources = (): string[] =>
    execFileSync('/usr/bin/git', ['ls-files', '-z', 'packages'], { cwd: REPO_ROOT, encoding: 'utf8' })
        .split('\0')
        .filter((file) => /\.[cm]?[jt]sx?$/u.test(file) && !/(?:__tests__|\/tests)\//u.test(file));

describe('the door ledger has one writer', () => {
    it('is the device door and nothing else', () => {
        const writers = sources().filter((file) => {
            const contents = readFileSync(join(REPO_ROOT, file), 'utf8');

            return contents.includes('appendLedger') && doorLedgerWrites(parse({ file, contents })).length > 0;
        });

        expect(writers).toEqual([DOOR]);
    });

    it.each([
        "import { ledgerFile } from '@kitchensink/e2e-plan/appendLedger'; ledgerFile(r, k, h, 'door');",
        "import { ledgerFile as at } from '@kitchensink/e2e-plan/appendLedger'; at(r, k, h, 'door');",
        "import * as ledger from './appendLedger.js'; ledger.ledgerFile(r, k, h, 'door');",
        // A writer the guard cannot read counts as the door's.
        "import { ledgerFile } from './appendLedger.js'; ledgerFile(r, k, h, writer);",
    ])('sees a door write in %s', (contents) => {
        expect(writesIn(contents)).toBe(1);
    });

    it.each([
        "import { ledgerFile } from './appendLedger.js'; ledgerFile(r, k, h, 'stories');",
        "// ledgerFile(r, k, h, 'door')\nimport { appendLedger } from './appendLedger.js'; const s = 'door';",
        "const ledgerFile = (a: string) => a; ledgerFile('door');",
    ])('sees none in %s', (contents) => {
        expect(writesIn(contents)).toBe(0);
    });
});
