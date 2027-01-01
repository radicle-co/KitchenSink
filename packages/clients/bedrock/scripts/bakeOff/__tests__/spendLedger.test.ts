import { appendFileSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { acquireRunLock, assertAffordable, openLedger, parseDollars, parseLimit } from '../spendLedger.js';
import { makeFolder } from './testFolder.js';

const fresh = (alreadySpentMicros = 0) => {
    const folder = makeFolder();

    return { folder, ledger: openLedger(folder, { newLedger: true, alreadySpentMicros }) };
};

const reopen = (folder: string) => openLedger(folder, { newLedger: false });
const ledgerFile = (folder: string) => join(folder, 'ledger.jsonl');

describe('the money keeper', () => {
    it('counts a reservation that was never settled in full', () => {
        const { folder, ledger } = fresh();

        ledger.reserve(500);

        expect(reopen(folder).spentMicros(0)).toBe(500);
    });

    it('counts the settled amount, and nothing for a released one', () => {
        const { folder, ledger } = fresh(10);

        ledger.settle(ledger.reserve(500), 40);
        ledger.release(ledger.reserve(700));

        expect(reopen(folder).spentMicros(0)).toBe(50);
    });

    it('allows a planned run that stays under the limit, and refuses one that reaches it', () => {
        const { ledger } = fresh(400);

        expect(assertAffordable(ledger, 1_001, [300, 300])).toBe(600);
        expect(() => assertAffordable(ledger, 1_000, [300, 300])).toThrow(/1000/);
        expect(() => assertAffordable(ledger, 999, [300, 300])).toThrow(/999/);
    });

    it.each([
        ['25', 25_000_000],
        ['18', 18_000_000],
        ['0.5', 500_000],
    ])('takes a limit of %s dollars', (text, micros) => {
        expect(parseLimit(text)).toBe(micros);
    });

    it.each(['26', '25.000001', '0', '-1', '', 'NaN', 'Infinity', '1e1', ' 5'])('refuses a limit of %j', (text) => {
        expect(() => parseLimit(text)).toThrow(/limit|dollar/);
    });

    it('refuses an amount that is not a number of dollars', () => {
        expect(() => parseDollars('ten')).toThrow(/dollar/);
    });

    it.each([
        {
            name: 'deleted',
            damage: (path: string) => {
                unlinkSync(path);
            },
        },
        {
            name: 'emptied',
            damage: (path: string) => {
                writeFileSync(path, '');
            },
        },
    ])('never reads a ledger that is $name during a run as nothing spent', ({ damage }) => {
        const { folder, ledger } = fresh();

        ledger.settle(ledger.reserve(500), 500);
        damage(ledgerFile(folder));

        expect(() => ledger.spentMicros(0)).toThrow(/first line/);
    });

    it('refuses money already spent for a ledger that exists', () => {
        const { folder } = fresh();

        expect(() => openLedger(folder, { newLedger: false, alreadySpentMicros: 5 })).toThrow(/--already-spent/);
    });

    it('gives a new folder no money without the flag, and an old ledger no second start', () => {
        const folder = makeFolder();

        expect(() => openLedger(folder, { newLedger: false })).toThrow(/--new-ledger/);

        openLedger(folder, { newLedger: true, alreadySpentMicros: 0 });

        expect(() => openLedger(folder, { newLedger: true, alreadySpentMicros: 0 })).toThrow(/already/);
    });

    it('refuses a new ledger without the money already spent', () => {
        expect(() => openLedger(makeFolder(), { newLedger: true })).toThrow(/--already-spent/);
    });

    it('refuses answers that have no ledger beside them', () => {
        const folder = makeFolder();

        writeFileSync(join(folder, 'answers.jsonl'), '{}\n');

        expect(() => openLedger(folder, { newLedger: true, alreadySpentMicros: 0 })).toThrow(/answers/);
    });

    it('makes a ledger beside an answers file that is empty', () => {
        const folder = makeFolder();

        writeFileSync(join(folder, 'answers.jsonl'), '');

        expect(openLedger(folder, { newLedger: true, alreadySpentMicros: 0 }).spentMicros(0)).toBe(0);
    });

    describe('a torn line', () => {
        it('counts a torn reservation at the larger of the largest reservation and the next worst case', () => {
            const { folder, ledger } = fresh();

            ledger.settle(ledger.reserve(900), 10);
            appendFileSync(ledgerFile(folder), '{"type":"reser');

            const after = reopen(folder);

            expect(after.spentMicros(100)).toBe(910);
            expect(after.spentMicros(1_000)).toBe(1_010);
            expect(after.tornLines).toBe(1);
        });

        it('counts a torn settlement twice, never too little', () => {
            const { folder, ledger } = fresh();

            ledger.reserve(300);
            appendFileSync(ledgerFile(folder), '{"type":"settled","id":"x","mic');

            expect(reopen(folder).spentMicros(0)).toBe(600);
        });

        it('keeps counting a torn line that later lines closed, and swallows no reservation', () => {
            const { folder, ledger } = fresh();

            ledger.reserve(300);
            appendFileSync(ledgerFile(folder), '{"type":"reser');
            reopen(folder).reserve(200);

            const after = reopen(folder);

            expect(after.spentMicros(0)).toBe(800);
            expect(after.tornLines).toBe(1);
        });

        it('takes a whole last line that only lacks its line end', () => {
            const { folder } = fresh();

            appendFileSync(ledgerFile(folder), '{"type":"reserved","id":"a","micros":77}');

            expect(reopen(folder).spentMicros(0)).toBe(77);
        });

        it('refuses a ledger whose first line does not read', () => {
            const folder = makeFolder();

            writeFileSync(ledgerFile(folder), '{"type":"ope\n');

            expect(() => reopen(folder)).toThrow(/first line/);
        });
    });

    it('writes files that only the owner of the folder can read', () => {
        const { folder } = fresh();

        expect(statSync(ledgerFile(folder)).mode & 0o777).toBe(0o600);
        expect(readFileSync(ledgerFile(folder), 'utf8')).toContain('opened');
    });

    it('lets one run at a time count, and names the process of a lock that is left', () => {
        const folder = makeFolder();
        const release = acquireRunLock(folder);

        expect(() => acquireRunLock(folder)).toThrow(String(process.pid));

        release();
        const next = acquireRunLock(folder);

        release();

        expect(() => acquireRunLock(folder)).toThrow(/run\.lock/);
        next();
    });
});
