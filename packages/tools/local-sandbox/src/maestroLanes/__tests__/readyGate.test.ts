/**
 * The door's ready gate: the named refusals, the diagnosis gate and the refusal of an explicit base. Each row names the
 * mutant it kills (qse 13.5 D1 to D4, 13.7 E1 to E4). A refusal is cited by its stable name (ADR-0111).
 */
import { describe, expect, it } from 'vitest';

import {
    REFUSAL_NEXT,
    readyVerdict,
    type GitFact,
    type PrFact,
    type ReadyFacts,
    type RefusalId,
} from '../readyGate.js';

const HEAD = 'aaaa';

type Found = Extract<PrFact, { kind: 'found' }>;

const found = (over: Partial<Found> = {}): Found => ({
    kind: 'found',
    state: 'OPEN',
    isDraft: false,
    headRefOid: HEAD,
    number: 692,
    baseRefOid: 'cccc',
    ci: 'success',
    fetch: 'ok',
    namedFlowFile: undefined,
    changedFiles: 'notNeeded',
    ...over,
});

/** What a ready verdict hands on: the commit, the pull request and the base the gate judged. */
const READY = { kind: 'ready', head: HEAD, pr: 692, baseRefOid: 'cccc' };

interface CommonOver {
    readonly inCi?: boolean;
    readonly turboScmBase?: string;
    readonly git?: GitFact;
}

const okGit: GitFact = { kind: 'ok', head: HEAD, dirty: false, detached: false };
const dirtyGit: GitFact = { kind: 'ok', head: HEAD, dirty: true, detached: false };

const normal = (pr: PrFact = found(), over: CommonOver = {}): ReadyFacts => ({
    inCi: false,
    turboScmBase: undefined,
    git: okGit,
    ...over,
    run: 'normal',
    pr,
});

const diagnosis = (
    over: CommonOver & { reason?: string; fetch?: 'ok' | 'failed'; onOriginMain?: boolean } = {},
): ReadyFacts => ({
    inCi: false,
    turboScmBase: undefined,
    git: okGit,
    reason: 'bisect the main failure',
    fetch: 'ok',
    onOriginMain: true,
    ...over,
    run: 'diagnosis',
});

const refusalsOf = (facts: ReadyFacts): readonly RefusalId[] => {
    const verdict = readyVerdict(facts);

    return verdict.kind === 'refused' ? verdict.refusals.map((refusal) => refusal.id) : [];
};

describe('readyVerdict, a normal run', () => {
    it('is ready for an open, non-draft PR at its head, clean, with the CI verdict passed', () => {
        expect(readyVerdict(normal())).toEqual(READY);
    });

    it('refuses noPullRequest when there is no PR, naming the next step', () => {
        const verdict = readyVerdict(normal({ kind: 'none' }));
        expect(refusalsOf(normal({ kind: 'none' }))).toEqual(['noPullRequest']);
        expect(verdict.kind === 'refused' && verdict.refusals[0]?.next).toMatch(/open a draft PR/iu);
    });

    it('refuses draftPullRequest for a draft', () => {
        expect(refusalsOf(normal(found({ isDraft: true })))).toEqual(['draftPullRequest']);
    });

    it('lets a draft through for the one flow it names when the branch changed that flow file (R5)', () => {
        const draft = found({
            isDraft: true,
            ci: 'pending',
            namedFlowFile: '.maestro/a.yaml',
            changedFiles: ['x.ts', '.maestro/a.yaml'],
        });
        expect(readyVerdict(normal(draft))).toEqual(READY);
    });

    it('never lets a PR that is not a draft skip the CI check, even for a named flow whose file changed', () => {
        // mutant: the waiver does not ask whether the PR is a draft
        const open = found({
            isDraft: false,
            ci: 'failure',
            namedFlowFile: '.maestro/a.yaml',
            changedFiles: ['.maestro/a.yaml'],
        });

        expect(refusalsOf(normal(open))).toEqual(['ciNotPassed']);
    });

    it('does not let a draft through when its named flow file is not among the changed files, or they are unread', () => {
        const named = { isDraft: true, namedFlowFile: '.maestro/a.yaml' } as const;
        expect(refusalsOf(normal(found({ ...named, changedFiles: ['.maestro/b.yaml'] })))).toContain(
            'draftPullRequest',
        );
        expect(refusalsOf(normal(found({ ...named, changedFiles: 'unreadable' })))).toContain('draftPullRequest');
        expect(refusalsOf(normal(found({ isDraft: true, changedFiles: ['.maestro/a.yaml'] })))).toContain(
            'draftPullRequest',
        );
    });

    it('refuses pullRequestNotOpen for a closed PR and for a merged one', () => {
        expect(refusalsOf(normal(found({ state: 'CLOSED' })))).toEqual(['pullRequestNotOpen']);
        expect(refusalsOf(normal(found({ state: 'MERGED' })))).toEqual(['pullRequestNotOpen']);
    });

    it('refuses githubUnreadable when the GitHub call fails: a gh error never reads as ready', () => {
        // key mutant: a gh error reads as ready
        expect(refusalsOf(normal({ kind: 'error', detail: 'HTTP 502' }))).toEqual(['githubUnreadable']);
    });

    it('refuses githubUnreadable when GitHub was not asked, so the pull request is unknown', () => {
        const verdict = readyVerdict(normal({ kind: 'notAsked' }));

        expect(verdict.kind === 'refused' && verdict.refusals.map((refusal) => refusal.id)).toEqual([
            'githubUnreadable',
        ]);
        expect(verdict.kind === 'refused' && verdict.refusals[0]?.cause).toMatch(/GitHub was not asked/u);
    });

    it('refuses ciUnreadable when the CI verdict cannot be read', () => {
        for (const ci of ['unreadable', 'unordered'] as const) {
            expect(refusalsOf(normal(found({ ci })))).toEqual(['ciUnreadable']);
        }

        const causeOf = (ci: 'unreadable' | 'unordered') => {
            const verdict = readyVerdict(normal(found({ ci })));

            return verdict.kind === 'refused' ? verdict.refusals[0]?.cause : undefined;
        };

        expect(causeOf('unordered')).toMatch(/could not be ordered/u);
        expect(causeOf('unreadable')).toMatch(/checks could not be read/u);
        const unread = readyVerdict(normal(found({ ci: 'unreadable' })));
        expect(unread.kind === 'refused' && unread.refusals[0]?.next).toMatch(/re-run the CI verdict check or push/u);
    });

    it('refuses baseFetchFailed when the base commit cannot be fetched', () => {
        expect(refusalsOf(normal(found({ fetch: 'failed' })))).toEqual(['baseFetchFailed']);
    });

    it('refuses dirtyWorkingCopy for uncommitted changes', () => {
        expect(refusalsOf(normal(found(), { git: dirtyGit }))).toEqual(['dirtyWorkingCopy']);
    });

    it('refuses headMoved when the local head is not the PR head', () => {
        expect(refusalsOf(normal(found({ headRefOid: 'bbbb' })))).toEqual(['headMoved']);
    });

    it('refuses ciNotPassed when the final CI check did not pass, and when it is missing or pending', () => {
        for (const ci of ['failure', 'pending', 'missing'] as const) {
            expect(refusalsOf(normal(found({ ci })))).toEqual(['ciNotPassed']);
        }
    });

    it('refuses gitUnreadable when git cannot say what the head or the tree is: a git error never reads as ready', () => {
        const facts = normal(found(), { git: { kind: 'error', detail: 'rev-parse HEAD: fatal' } });
        expect(refusalsOf(facts)).toEqual(['gitUnreadable']);
    });

    it('refuses detachedHead with the right next step, and does not ask what the PR says', () => {
        const verdict = readyVerdict(normal({ kind: 'none' }, { git: { ...okGit, detached: true } }));
        expect(verdict.kind === 'refused' && verdict.refusals.map((r) => r.id)).toEqual(['detachedHead']);
        expect(verdict.kind === 'refused' && verdict.refusals[0]?.next).toMatch(/check out the pull request's branch/u);
    });

    it('lists every cause once, each with its cause and next step, and a dirty tree with a moved head is two causes', () => {
        const verdict = readyVerdict(normal(found({ ci: 'failure', headRefOid: 'bbbb' }), { git: dirtyGit }));
        expect(verdict.kind === 'refused' && verdict.refusals.map((r) => r.id)).toEqual([
            'dirtyWorkingCopy',
            'headMoved',
            'ciNotPassed',
        ]);
        expect(verdict.kind === 'refused' && verdict.refusals.every((r) => r.cause !== '' && r.next !== '')).toBe(true);
    });

    it('gives every refusal name its own next step from the one table', () => {
        const verdict = readyVerdict(normal(found({ ci: 'failure' })));
        expect(verdict.kind === 'refused' && verdict.refusals[0]?.next).toBe(REFUSAL_NEXT.ciNotPassed);
    });
});

describe('readyVerdict, a diagnosis run', () => {
    it('passes on a commit on the fetched origin/main with no PR facts at all, and carries its reason', () => {
        // No pull request and no base: a diagnosis run has neither to claim.
        expect(readyVerdict(diagnosis())).toEqual({ kind: 'diagnosis', head: HEAD, reason: 'bisect the main failure' });
    });

    it('carries the reason trimmed, so a padded reason is kept clean', () => {
        expect(readyVerdict(diagnosis({ reason: '  bisect the main failure  ' }))).toEqual({
            kind: 'diagnosis',
            head: HEAD,
            reason: 'bisect the main failure',
        });
    });

    it('D1: refuses a commit that is not on origin/main (a PR branch commit)', () => {
        expect(refusalsOf(diagnosis({ onOriginMain: false }))).toEqual(['notOnOriginMain']);
    });

    it('D3: keeps the uncommitted-changes refusal', () => {
        expect(refusalsOf(diagnosis({ git: dirtyGit }))).toEqual(['dirtyWorkingCopy']);
    });

    it('keeps the fetch refusal: with no fetched origin/main the ancestry is unknown', () => {
        expect(refusalsOf(diagnosis({ fetch: 'failed', onOriginMain: false }))).toEqual(['originMainFetchFailed']);
    });

    it('refuses a diagnosis with a blank reason', () => {
        expect(refusalsOf(diagnosis({ reason: '' }))).toEqual(['noDiagnosisReason']);
        expect(refusalsOf(diagnosis({ reason: '   ' }))).toEqual(['noDiagnosisReason']);
    });

    it('refuses gitUnreadable here too', () => {
        expect(refusalsOf(diagnosis({ git: { kind: 'error', detail: 'x' } }))).toEqual(['gitUnreadable']);
    });
});

describe('readyVerdict, the explicit base (E1 and E3)', () => {
    it('E1: refuses a set TURBO_SCM_BASE outside CI, naming the next step', () => {
        const verdict = readyVerdict(normal(found(), { turboScmBase: 'HEAD~1' }));
        expect(verdict.kind === 'refused' && verdict.refusals.map((r) => r.id)).toEqual(['turboScmBase']);
        expect(verdict.kind === 'refused' && verdict.refusals[0]?.next).toMatch(/unset TURBO_SCM_BASE/u);
    });

    it('E1: refuses it for a diagnosis run too', () => {
        expect(refusalsOf(diagnosis({ turboScmBase: 'HEAD~1' }))).toEqual(['turboScmBase']);
    });

    it('E3: honours it in CI (the variable is CI-only today)', () => {
        expect(readyVerdict(normal(found(), { inCi: true, turboScmBase: 'origin/main' }))).toEqual(READY);
    });

    it('treats an empty TURBO_SCM_BASE as not set', () => {
        expect(readyVerdict(normal(found(), { turboScmBase: '' }))).toEqual(READY);
    });
});

describe('readyVerdict: the draft waiver reads a list of files, never an error text', () => {
    it('refuses a draft whose changed files could not be read, though the error names the flow', () => {
        const draft = found({
            isDraft: true,
            namedFlowFile: '.maestro/a.yaml',
            changedFiles: 'could not read .maestro/a.yaml' as Found['changedFiles'],
        });

        expect(refusalsOf(normal(draft))).toContain('draftPullRequest');
    });
});

describe('readyVerdict: every refusal says why', () => {
    const bad = { isDraft: true, headRefOid: 'bbbb', fetch: 'failed', ci: 'failure' } as const;

    it.each<[string, ReadyFacts]>([
        ['no pull request', normal({ kind: 'none' })],
        ['GitHub unreadable', normal({ kind: 'error', detail: 'boom' })],
        ['a closed pull request', normal(found({ state: 'CLOSED' }))],
        ['every fault of an open one', normal(found(bad))],
        ['an empty diagnosis, fetch failed', diagnosis({ reason: ' ', fetch: 'failed' })],
        ['a diagnosis off main', diagnosis({ onOriginMain: false })],
        [
            'TURBO_SCM_BASE and git unreadable',
            normal(found(), { turboScmBase: 'x', git: { kind: 'error', detail: 'd' } }),
        ],
        ['a detached head', normal(found(), { git: { kind: 'ok', head: HEAD, dirty: false, detached: true } })],
    ])('%s', (_name, facts) => {
        const verdict = readyVerdict(facts);
        const causes = verdict.kind === 'refused' ? verdict.refusals.map((refusal) => refusal.cause) : [];

        expect(causes.length).toBeGreaterThan(0);
        expect(causes.every((cause) => /\S+ \S+/u.test(cause))).toBe(true);
    });

    it('adds the diagnosis refusals to an unreadable git', () => {
        const facts = { ...diagnosis({ reason: '' }), git: { kind: 'error', detail: 'd' } } as ReadyFacts;

        expect(refusalsOf(facts)).toEqual(['gitUnreadable', 'noDiagnosisReason']);
    });
});
