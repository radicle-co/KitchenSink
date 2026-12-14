/**
 * The door's ready gate: the six refusals, the diagnosis gate and the refusal of an explicit base. Each row names the
 * mutant it kills (qse 13.5 D1 to D4, 13.7 E1 to E4).
 */
import { describe, expect, it } from 'vitest';

import { readyVerdict, type ReadyFacts } from '../readyGate.js';

const HEAD = 'aaaa';

const ready = (over: Partial<ReadyFacts> = {}): ReadyFacts => ({
    inCi: false,
    turboScmBase: undefined,
    diagnosisRequested: false,
    diagnosisReason: '',
    pr: { kind: 'found', state: 'OPEN', isDraft: false, headRefOid: HEAD },
    ci: 'success',
    localHead: HEAD,
    dirty: false,
    fetch: 'ok',
    commitOnOriginMain: false,
    flowFileRun: false,
    ...over,
});

const refusalsOf = (facts: ReadyFacts): readonly number[] => {
    const verdict = readyVerdict(facts);

    return verdict.kind === 'refused' ? verdict.refusals.map((refusal) => refusal.id) : [];
};

describe('readyVerdict, a normal run', () => {
    it('is ready for an open, non-draft PR at its head, clean, with the CI verdict passed', () => {
        expect(readyVerdict(ready())).toEqual({ kind: 'ready' });
    });

    it('refuses 1 when there is no PR, naming the next step', () => {
        const verdict = readyVerdict(ready({ pr: { kind: 'none' } }));
        expect(refusalsOf(ready({ pr: { kind: 'none' } }))).toEqual([1]);
        expect(verdict.kind === 'refused' && verdict.refusals[0]?.next).toMatch(/open a draft PR/iu);
    });

    it('refuses 2 for a draft', () => {
        expect(refusalsOf(ready({ pr: { kind: 'found', state: 'OPEN', isDraft: true, headRefOid: HEAD } }))).toEqual([
            2,
        ]);
    });

    it('lets a draft through for one flow file run whose file the branch changed (R5)', () => {
        const draft = { kind: 'found', state: 'OPEN', isDraft: true, headRefOid: HEAD } as const;
        expect(readyVerdict(ready({ pr: draft, flowFileRun: true, ci: 'pending' }))).toEqual({ kind: 'ready' });
    });

    it('refuses 3 for a closed PR and for a merged one', () => {
        expect(refusalsOf(ready({ pr: { kind: 'found', state: 'CLOSED', isDraft: false, headRefOid: HEAD } }))).toEqual(
            [3],
        );
        expect(refusalsOf(ready({ pr: { kind: 'found', state: 'MERGED', isDraft: false, headRefOid: HEAD } }))).toEqual(
            [3],
        );
    });

    it('refuses 4 when the GitHub call fails: a gh error never reads as ready', () => {
        // key mutant: a gh error reads as ready
        expect(refusalsOf(ready({ pr: { kind: 'error', detail: 'HTTP 502' } }))).toEqual([4]);
    });

    it('refuses 4 when the CI verdict cannot be read', () => {
        expect(refusalsOf(ready({ ci: 'error' }))).toEqual([4]);
    });

    it('refuses 4 when the base commit cannot be fetched', () => {
        expect(refusalsOf(ready({ fetch: 'failed' }))).toEqual([4]);
    });

    it('refuses 5 for uncommitted changes', () => {
        expect(refusalsOf(ready({ dirty: true }))).toEqual([5]);
    });

    it('refuses 5 when the local head is not the PR head', () => {
        expect(refusalsOf(ready({ localHead: 'bbbb' }))).toEqual([5]);
    });

    it('refuses 6 when the final CI check did not pass, and when it is missing or pending', () => {
        for (const ci of ['failure', 'pending', 'missing'] as const) {
            expect(refusalsOf(ready({ ci }))).toEqual([6]);
        }
    });

    it('lists every refusal at once, each with its cause and next step', () => {
        const verdict = readyVerdict(ready({ dirty: true, ci: 'failure' }));
        expect(verdict.kind === 'refused' && verdict.refusals.map((r) => r.id)).toEqual([5, 6]);
        expect(verdict.kind === 'refused' && verdict.refusals.every((r) => r.cause !== '' && r.next !== '')).toBe(true);
    });
});

describe('readyVerdict, a diagnosis run', () => {
    const diagnosis = (over: Partial<ReadyFacts> = {}): ReadyFacts =>
        ready({
            diagnosisRequested: true,
            diagnosisReason: 'bisect the main failure',
            commitOnOriginMain: true,
            pr: { kind: 'none' },
            ci: 'missing',
            localHead: 'cccc',
            ...over,
        });

    it('passes on a commit on the fetched origin/main, waiving 1, 2, 3, 6 and the head match, and carries its reason', () => {
        expect(readyVerdict(diagnosis())).toEqual({ kind: 'diagnosis', reason: 'bisect the main failure' });
    });

    it('waives 2, 3 and 6 as well when a PR exists', () => {
        const draft = { kind: 'found', state: 'CLOSED', isDraft: true, headRefOid: 'dddd' } as const;
        expect(readyVerdict(diagnosis({ pr: draft, ci: 'failure' })).kind).toBe('diagnosis');
    });

    it('D1: refuses a commit that is not on origin/main (a PR branch commit)', () => {
        expect(refusalsOf(diagnosis({ commitOnOriginMain: false }))).toEqual([7]);
    });

    it('D3: keeps the uncommitted-changes refusal', () => {
        expect(refusalsOf(diagnosis({ dirty: true }))).toEqual([5]);
    });

    it('keeps the fetch refusal: with no fetched origin/main the ancestry is unknown', () => {
        expect(refusalsOf(diagnosis({ fetch: 'failed', commitOnOriginMain: false }))).toContain(4);
    });

    it('refuses a diagnosis with no reason, or a blank one', () => {
        expect(refusalsOf(diagnosis({ diagnosisReason: '' }))).toEqual([8]);
        expect(refusalsOf(diagnosis({ diagnosisReason: '   ' }))).toEqual([8]);
    });

    it('is not offered to a run that did not ask for it, however much it looks like one', () => {
        expect(readyVerdict(diagnosis({ diagnosisRequested: false })).kind).toBe('refused');
    });
});

describe('readyVerdict, the explicit base (E1 and E3)', () => {
    it('E1: refuses a set TURBO_SCM_BASE outside CI, naming the next step', () => {
        const verdict = readyVerdict(ready({ turboScmBase: 'HEAD~1' }));
        expect(verdict.kind === 'refused' && verdict.refusals.map((r) => r.id)).toEqual([9]);
        expect(verdict.kind === 'refused' && verdict.refusals[0]?.next).toMatch(/unset TURBO_SCM_BASE/u);
    });

    it('E1: refuses it for a diagnosis run too', () => {
        const facts = ready({
            turboScmBase: 'HEAD~1',
            diagnosisRequested: true,
            diagnosisReason: 'x',
            commitOnOriginMain: true,
        });
        expect(refusalsOf(facts)).toEqual([9]);
    });

    it('E3: honours it in CI (the variable is CI-only today)', () => {
        expect(readyVerdict(ready({ inCi: true, turboScmBase: 'origin/main' }))).toEqual({ kind: 'ready' });
    });

    it('treats an empty TURBO_SCM_BASE as not set', () => {
        expect(readyVerdict(ready({ turboScmBase: '' }))).toEqual({ kind: 'ready' });
    });
});
