import { describe, expect, it } from 'vitest';

import { ledgerBaseOf } from '../ledgerBase.js';

const HEAD = 'c'.repeat(40);
const stamp = {
    version: 1,
    platform: 'android',
    branch: 'b',
    tree: 't',
    head: HEAD,
    owed: [],
    at: '2026-12-14T10:00:00.000Z',
} as const;

describe('ledgerBaseOf', () => {
    it('reads a stamp base as this branch own pass record at the stamp head', () => {
        expect(ledgerBaseOf({ kind: 'stamp', tree: 't', owed: [] }, stamp)).toEqual({
            kind: 'passRecord',
            commit: HEAD,
        });
    });

    it('records the planner merge base as a merge base, which the evidence rule can accept (R2)', () => {
        expect(ledgerBaseOf({ kind: 'mergeBase', commit: HEAD }, null)).toEqual({ kind: 'mergeBase', commit: HEAD });
    });

    it('reads a merge base that is no commit as none, so it is never evidence', () => {
        expect(ledgerBaseOf({ kind: 'mergeBase', commit: 'main' }, null)).toMatchObject({ kind: 'none' });
    });

    it('reads no base as none, with the planner reason', () => {
        expect(ledgerBaseOf({ kind: 'none', reason: 'no green run is recorded for b on android' }, null)).toEqual({
            kind: 'none',
            reason: 'no green run is recorded for b on android',
        });
    });

    it('reads an explicit or CI ref as none, never as a merge base the door did not compute', () => {
        expect(ledgerBaseOf({ kind: 'ref', ref: 'origin/main' }, null)).toEqual({
            kind: 'none',
            reason: 'measured from the ref origin/main, not from a merge base the door computed',
        });
    });

    it('reads a stamp base with no stamp as none (the plan and the stamp disagree, so the base is not trusted)', () => {
        expect(ledgerBaseOf({ kind: 'stamp', tree: 't', owed: [] }, null)).toMatchObject({ kind: 'none' });
    });

    it('reads a stamp whose head is not a full commit as none', () => {
        expect(ledgerBaseOf({ kind: 'stamp', tree: 't', owed: [] }, { ...stamp, head: 'abc' })).toMatchObject({
            kind: 'none',
        });
    });
});

describe('ledgerBaseOf: a stamp whose head is not a commit', () => {
    it.each([`x${HEAD}`, `${HEAD}c`])('reads a stamp at %s as none', (head) => {
        expect(ledgerBaseOf({ kind: 'stamp', tree: 't', owed: [] }, { ...stamp, head })).toMatchObject({
            kind: 'none',
        });
    });
});

describe('ledgerBaseOf: why there is no base', () => {
    it('says the pass record could not be read back', () => {
        expect(ledgerBaseOf({ kind: 'stamp', tree: 't', owed: [] }, null)).toEqual({
            kind: 'none',
            reason: 'the planner named a pass record the door could not read back',
        });
    });
});

describe('ledgerBaseOf: a merge base that is no commit', () => {
    it('says the planner named it', () => {
        expect(ledgerBaseOf({ kind: 'mergeBase', commit: 'main' }, null)).toEqual({
            kind: 'none',
            reason: 'the planner named a merge base that is no commit',
        });
    });
});
