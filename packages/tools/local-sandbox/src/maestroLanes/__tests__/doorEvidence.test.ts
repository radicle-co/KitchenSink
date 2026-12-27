import { encodeLedgerLine, selectionDigest, type LedgerEvent } from '@kitchensink/e2e-plan/runLedger';
import { describe, expect, it, vi } from 'vitest';

import {
    evidenceContextOf,
    mergeBaseCommit,
    readDoorEvidence,
    type DoorEvidenceContext,
    type DoorEvidencePorts,
} from '../doorEvidence.js';

const HEAD = 'a'.repeat(40);
const MERGE_BASE = 'c'.repeat(40);
const BASE_REF = 'b'.repeat(40);
const AT = '2026-12-25T10:00:00.000Z';
const OWN = '/ledger/host.door.jsonl';
const OTHER = '/ledger/other.door.jsonl';

type Outcome = 'passed' | 'failed';

/** The lines of one complete run of `flows`; a failed flow failed at the step `Tap on "Save"`. */
function run(input: {
    readonly runId: string;
    readonly head?: string;
    readonly flows: Readonly<Record<string, Outcome>>;
    readonly runKind?: 'tier' | 'oneOff' | 'diagnosis';
    readonly base?: Extract<LedgerEvent, { ev: 'start' }>['base'];
}): string {
    const ids = Object.keys(input.flows);
    const common = { v: 1 as const, runId: input.runId, at: AT };
    const failed = Object.values(input.flows).filter((outcome) => outcome === 'failed').length;
    const start = {
        ...common,
        ev: 'start' as const,
        host: 'h',
        platform: 'android' as const,
        head: input.head ?? HEAD,
        selected: ids.length,
        selection: selectionDigest(ids),
        reasons: [],
        base: input.base ?? { kind: 'mergeBase' as const, commit: MERGE_BASE },
    };
    const events: LedgerEvent[] = [
        input.runKind === 'diagnosis'
            ? { ...start, runKind: 'diagnosis', diagnosisReason: 'why' }
            : { ...start, runKind: input.runKind ?? 'tier' },
        ...ids.map((flow): LedgerEvent => {
            const flowCommon = { ...common, ev: 'flow' as const, flow, seconds: 1, phases: {} };

            return input.flows[flow] === 'failed'
                ? {
                      ...flowCommon,
                      outcome: 'failed',
                      failureClass: 'unknown',
                      firstFailedStep: 'Tap on "Save"',
                      errorText: 'Element not found',
                  }
                : { ...flowCommon, outcome: 'passed' };
        }),
        { ...common, ev: 'end', selected: ids.length, passed: ids.length - failed, failed, skipped: 0 },
    ];

    return events.map(encodeLedgerLine).join('');
}

const ports = (files: Readonly<Partial<Record<string, string>>>, mergeBase: string | null = MERGE_BASE) =>
    ({
        readFile: (file) => {
            const text = files[file];

            if (text === undefined) {
                throw new Error(`no ${file}`);
            }

            return text;
        },
        listLedgerFiles: () => Object.keys(files),
        mergeBase: vi.fn(() => Promise.resolve(mergeBase ?? undefined)),
    }) satisfies DoorEvidencePorts;

const context = (over: Partial<DoorEvidenceContext> = {}): DoorEvidenceContext => ({
    runId: 'now-1',
    ownFile: OWN,
    platforms: ['android'],
    head: HEAD,
    baseRefOid: BASE_REF,
    ownPassRecordCommit: () => undefined,
    tierDigest: () => selectionDigest(['a']),
    owed: () => [],
    ...over,
});

const now = (flows: Readonly<Record<string, Outcome>>, over: Partial<Parameters<typeof run>[0]> = {}) =>
    run({ runId: 'now-1.android', flows, ...over });
const onMain = (runId: string, head = MERGE_BASE) => run({ runId, head, flows: { a: 'failed' } });
const text = async (given: DoorEvidencePorts, over: Partial<DoorEvidenceContext> = {}) =>
    (await readDoorEvidence(given, context(over))).join('\n');

describe('readDoorEvidence', () => {
    it('gives evidence yes for a complete run that passed, read from disk', async () => {
        const lines = await text(ports({ [OWN]: now({ a: 'passed' }) }));

        expect(lines).toMatch(/android: 1 of 1 passed$/mu);
        expect(lines).toMatch(/android: evidence yes$/mu);
    });

    it('asks git for the merge base of the judged base, and says a failure also on main fails there too', async () => {
        const given = ports({ [OWN]: now({ a: 'failed' }), [OTHER]: onMain('main-1.android') });
        const lines = await text(given);

        expect(given.mergeBase).toHaveBeenCalledWith(BASE_REF);
        expect(lines).toMatch(/failed: a \(step: Tap on "Save"\), fails on main too$/mu);
        expect(lines).toMatch(/android: evidence no/u);
    });

    it('compares only with runs the door wrote, never a story file', async () => {
        // P2 mutant: every ledger file read, so a story run of a dirty tree pairs
        const lines = await text(
            ports({ [OWN]: now({ a: 'failed' }), '/ledger/host.stories.jsonl': onMain('story-1.android') }),
        );

        expect(lines).not.toMatch(/fails on main too/u);
    });

    it('compares only with runs at the merge base', async () => {
        const lines = await text(
            ports({ [OWN]: now({ a: 'failed' }), [OTHER]: onMain('old-1.android', 'd'.repeat(40)) }),
        );

        expect(lines).not.toMatch(/fails on main too/u);
    });

    it('never compares a run with itself, when the head is the merge base', async () => {
        const lines = await text(ports({ [OWN]: now({ a: 'failed' }, { head: MERGE_BASE }) }), { head: MERGE_BASE });

        expect(lines).not.toMatch(/fails on main too/u);
    });

    it('asks git nothing and compares nothing for a diagnosis run, which names no base', async () => {
        const given = ports({
            [OWN]: now({ a: 'failed' }, { runKind: 'diagnosis' }),
            [OTHER]: onMain('main-1.android'),
        });
        const lines = await text(given, { baseRefOid: undefined });

        expect(given.mergeBase).not.toHaveBeenCalled();
        expect(lines).not.toMatch(/fails on main too/u);
        expect(lines).toMatch(/evidence no \(a diagnosis run is never evidence\)/u);
    });

    it('compares a diagnosis run with nothing, even when it is given a base', async () => {
        const lines = await text(
            ports({ [OWN]: now({ a: 'failed' }, { runKind: 'diagnosis' }), [OTHER]: onMain('main-1.android') }),
        );

        expect(lines).not.toMatch(/fails on main too/u);
    });

    it('gives evidence no and compares nothing when git cannot say the merge base', async () => {
        const lines = await text(ports({ [OWN]: now({ a: 'passed' }) }, null));

        expect(lines).toMatch(/android: the merge base is unknown/u);
        expect(lines).toMatch(/android: evidence no$/mu);
        expect(lines).not.toMatch(/evidence yes/u);
    });

    it('takes a pass-record base only when it is this branch’s own record', async () => {
        const own = now({ a: 'passed' }, { base: { kind: 'passRecord', commit: 'e'.repeat(40) } });

        expect(await text(ports({ [OWN]: own }), { ownPassRecordCommit: () => 'e'.repeat(40) })).toMatch(/yes$/mu);
        expect(await text(ports({ [OWN]: own }))).toMatch(/evidence no$/mu);
    });

    it('says evidence no, never nothing, when the ledger cannot be read', async () => {
        const lines = await text(ports({}), { platforms: ['android', 'ios'] });

        expect(lines).toBe('android: evidence no (ledger unreadable)\nios: evidence no (ledger unreadable)');
    });

    it('still reports the run when another file cannot be read, comparing with what it could read', async () => {
        const given = ports({ [OWN]: now({ a: 'failed' }) });
        const lines = await text({ ...given, listLedgerFiles: () => [OWN, OTHER] });

        expect(lines).toMatch(/android: 0 of 1 passed, 1 failed/u);
        expect(lines).not.toMatch(/fails on main too/u);
    });

    it('says a named platform with no events left no complete record', async () => {
        const lines = await text(ports({ [OWN]: now({ a: 'passed' }) }), { platforms: ['ios'] });

        expect(lines).toBe('ios: the run left no complete record\nios: evidence no');
    });

    it('leaves a failed run failed after a diagnosis rerun of it passes at the same head', async () => {
        // P6 mutant: the passing rerun counts, or clears the earlier failure
        const rerun = run({ runId: 'again-1.android', flows: { a: 'passed' }, runKind: 'diagnosis' });
        const given = ports({ [OWN]: now({ a: 'failed' }), [OTHER]: rerun });

        expect(await text(given)).toMatch(/android: evidence no$/mu);
        expect(await text(ports({ [OWN]: rerun }), { runId: 'again-1' })).toMatch(
            /android: evidence no \(a diagnosis/mu,
        );
    });

    it('gives no evidence for a rerun of only the flow that failed', async () => {
        // P6 mutant: a passing run of named flows counts as the tier
        const lines = await text(ports({ [OWN]: now({ a: 'passed' }, { runKind: 'oneOff' }) }));

        expect(lines).toMatch(/android: evidence no/u);
    });
});

describe('readDoorEvidence: a merge base git cannot give', () => {
    const UNKNOWN = /the merge base is unknown/u;

    it('gives no evidence even to a passed run based on its own pass record', async () => {
        // mutant: the verdict asked with no merge base
        const own = now({ a: 'passed' }, { base: { kind: 'passRecord', commit: 'e'.repeat(40) } });
        const lines = await text(ports({ [OWN]: own }, null), { ownPassRecordCommit: () => 'e'.repeat(40) });

        expect(lines).toMatch(/android: evidence no/u);
        expect(lines).toMatch(UNKNOWN);
    });

    it('says nothing about a merge base it knows, or one a diagnosis run never had', async () => {
        const given = { [OWN]: now({ a: 'passed' }) };

        expect(await text(ports(given))).not.toMatch(UNKNOWN);
        expect(await text(ports(given), { baseRefOid: undefined })).not.toMatch(UNKNOWN);
    });
});

describe('readDoorEvidence: a run whose start line was lost', () => {
    it('gives no evidence instead of failing', async () => {
        const startless = now({ a: 'passed' }).split('\n').slice(1).join('\n');

        expect(await text(ports({ [OWN]: startless }))).toMatch(/android: evidence no/u);
    });
});

describe('mergeBaseCommit', () => {
    it('takes what git prints only when it is a commit', () => {
        expect(mergeBaseCommit(MERGE_BASE)).toBe(MERGE_BASE);
        expect(mergeBaseCommit('garbage')).toBeUndefined();
        expect(mergeBaseCommit(undefined)).toBeUndefined();
    });
});

describe('evidenceContextOf', () => {
    const run = { runId: 'r', ownFile: OWN, platforms: ['android'] as const, head: HEAD };
    const ready = { kind: 'ready', head: HEAD, pr: 692, baseRefOid: BASE_REF } as const;
    const choices = new Map([['android' as const, { planned: { previous: { head: MERGE_BASE } } }]]);
    const whole = new Map([['android' as const, { digest: 'd', owed: ['o'] }]]);

    it('compares a ready run with the base commit the gate read', () => {
        const context = evidenceContextOf(run, ready, choices, whole);

        expect(context.baseRefOid).toBe(BASE_REF);
        expect(context.ownPassRecordCommit('android')).toBe(MERGE_BASE);
        expect(context.tierDigest('android')).toBe('d');
        expect(context.owed('android')).toEqual(['o']);
    });

    it('names no pass record for a platform measured from nothing, or not measured at all', () => {
        for (const choice of [{}, { planned: { previous: null } }]) {
            const context = evidenceContextOf(run, ready, new Map([['android' as const, choice]]), whole);

            expect(context.ownPassRecordCommit('android')).toBeUndefined();
        }
    });

    it('has no base for a diagnosis run, and claims nothing for a platform with no facts', () => {
        const context = evidenceContextOf(run, { kind: 'diagnosis', head: HEAD, reason: 'why' }, choices, whole);

        expect(context.baseRefOid).toBeUndefined();
        expect(context.ownPassRecordCommit('ios')).toBeUndefined();
        expect(context.tierDigest('ios')).toBe('');
        expect(context.owed('ios')).toEqual([]);
    });
});
