import { describe, expect, it } from 'vitest';

import { ledgerBaseOf, stampStartOf } from '../ledgerBase.js';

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

describe('stampStartOf', () => {
    const start = { planTree: 't', previous: undefined };

    it('keeps the start of an ordinary run, so its green run moves the pass record', () => {
        expect(stampStartOf('ready', start)).toBe(start);
    });

    it('drops the start of a diagnosis run, which never writes a pass record (D4)', () => {
        expect(stampStartOf('diagnosis', start)).toBeUndefined();
    });

    it('passes no start through as none', () => {
        expect(stampStartOf('ready', undefined)).toBeUndefined();
    });
});
