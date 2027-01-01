/**
 * The facts adapter behind the ready gate: every `gh` and `git` answer becomes a fact, and anything it cannot read
 * becomes an `error` or `failed` fact, never a ready one. A fake exec stands in for the two tools.
 */
import { describe, expect, it } from 'vitest';

import { mergeBaseOf } from '@kitchensink/e2e-plan/gitChangeSet';
import { collectReadyFacts, readTree, type ExecResult, type ReadyFactsInput } from '../readyFacts.js';
import type { ReadyFacts } from '../readyGate.js';

const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const ok = (stdout = ''): ExecResult => ({ code: 0, stdout, stderr: '' });
const fail = (stderr: string, code = 1): ExecResult => ({ code, stdout: '', stderr });

const T0 = '2026-12-14T10:00:00Z';
const T1 = '2026-12-14T11:00:00Z';

const prJson = (over: Record<string, unknown> = {}, ciConclusion: string | null = 'SUCCESS'): string =>
    JSON.stringify({
        number: 692,
        state: 'OPEN',
        isDraft: false,
        headRefOid: HEAD,
        baseRefOid: BASE,
        statusCheckRollup:
            ciConclusion === null
                ? [{ name: 'GATE', conclusion: 'SUCCESS' }]
                : [
                      { name: 'GATE', conclusion: 'SUCCESS' },
                      { name: 'ci / CI verdict', status: 'COMPLETED', conclusion: ciConclusion, startedAt: T0 },
                  ],
        ...over,
    });

/** A scripted exec: the first rule whose key is a prefix of `cmd args` answers. */
const exec =
    (rules: Record<string, ExecResult>) =>
    (command: string, args: readonly string[]): Promise<ExecResult> => {
        const line = [command, ...args].join(' ');
        const hit = Object.entries(rules).find(([key]) => line.startsWith(key));

        return Promise.resolve(hit === undefined ? fail(`unscripted: ${line}`, 127) : hit[1]);
    };

const normalRules = (over: Record<string, ExecResult> = {}): Record<string, ExecResult> => ({
    'gh pr view': ok(prJson()),
    'git rev-parse HEAD': ok(`${HEAD}\n`),
    'git status --porcelain': ok(''),
    'git symbolic-ref --quiet HEAD': ok('refs/heads/x\n'),
    [`git fetch origin ${BASE}`]: ok(),
    ...over,
});

const input = (rules: Record<string, ExecResult>, over: Partial<ReadyFactsInput> = {}): ReadyFactsInput => ({
    exec: exec(rules),
    env: {},
    flows: undefined,
    flowFileOf: (flow) => `.maestro/${flow}.yaml`,
    ...over,
});

/** An exec that logs each call as one line and answers from the given rules. */
const recordCalls =
    (seen: string[], answers: Record<string, ExecResult>) => async (command: string, args: readonly string[]) => {
        seen.push([command, ...args].join(' '));

        return exec(answers)(command, args);
    };

const withRollup = (rollup: unknown[]) => ok(JSON.stringify({ ...JSON.parse(prJson()), statusCheckRollup: rollup }));
const verdict = (status: string, conclusion: string | null, startedAt: string | null = T0) => ({
    name: 'ci / CI verdict',
    status,
    conclusion,
    ...(startedAt === null ? {} : { startedAt }),
});

/** The PR fact, or a failure of the test when the facts are not a normal run with a found PR. */
const prOf = (facts: ReadyFacts) => {
    if (facts.run !== 'normal' || facts.pr.kind !== 'found') {
        throw new Error('expected a normal run with a found PR');
    }

    return facts.pr;
};

describe('collectReadyFacts, a normal run', () => {
    it('reads an open PR at its head with a passed CI verdict, a clean tree and a fetched base', async () => {
        const facts = await collectReadyFacts(input(normalRules()));
        expect(facts).toMatchObject({
            run: 'normal',
            inCi: false,
            git: { kind: 'ok', head: HEAD, dirty: false, detached: false },
            pr: {
                kind: 'found',
                state: 'OPEN',
                isDraft: false,
                number: 692,
                headRefOid: HEAD,
                baseRefOid: BASE,
                ci: 'success',
                fetch: 'ok',
            },
        });
    });

    it('reads no PR when gh says there is none, or for a branch that was never pushed', async () => {
        for (const stderr of ['no pull requests found for branch "x"', 'no remote for "eng29/x@{push}" found']) {
            const facts = await collectReadyFacts(input(normalRules({ 'gh pr view': fail(stderr) })));
            expect(facts).toMatchObject({ run: 'normal', pr: { kind: 'none' } });
        }
    });

    it('reads an error, never a PR, when gh fails for any other reason (a gh error never reads as ready)', async () => {
        const facts = await collectReadyFacts(input(normalRules({ 'gh pr view': fail('HTTP 502: bad gateway') })));
        expect(facts).toMatchObject({ pr: { kind: 'error' } });
    });

    it('reads an error when gh prints something that is not the expected JSON', async () => {
        for (const stdout of [
            '',
            'not json',
            '{"state":"OPEN"}',
            '{"state":"WEIRD","isDraft":false,"headRefOid":"x"}',
        ]) {
            const facts = await collectReadyFacts(input(normalRules({ 'gh pr view': ok(stdout) })));
            expect(facts).toMatchObject({ pr: { kind: 'error' } });
        }
    });

    it('reads an error when the pull request number is missing or is not a number', async () => {
        // mutant: the number optional, so a ready verdict could name no pull request
        for (const number of [undefined, '692', 0]) {
            const facts = await collectReadyFacts(input(normalRules({ 'gh pr view': ok(prJson({ number })) })));
            expect(facts, String(number)).toMatchObject({ pr: { kind: 'error' } });
        }
    });

    it('asks gh for the pull request number', async () => {
        const calls: string[] = [];
        const facts = input(normalRules());

        await collectReadyFacts({
            ...facts,
            exec: (command, args) => {
                calls.push([command, ...args].join(' '));

                return facts.exec(command, args);
            },
        });

        expect(calls.find((call) => call.startsWith('gh pr view'))).toMatch(/--json [^ ]*\bnumber\b/u);
    });

    it('maps the CI verdict check: success, failure, pending, and missing when there is no such check', async () => {
        const ci = async (check: unknown) =>
            prOf(await collectReadyFacts(input(normalRules({ 'gh pr view': withRollup([check]) })))).ci;
        expect(await ci(verdict('COMPLETED', 'SUCCESS'))).toBe('success');
        expect(await ci(verdict('COMPLETED', 'FAILURE'))).toBe('failure');
        expect(await ci(verdict('COMPLETED', 'CANCELLED'))).toBe('failure');
        expect(await ci(verdict('COMPLETED', 'SKIPPED'))).toBe('failure');
        expect(await ci(verdict('IN_PROGRESS', ''))).toBe('pending');
        const noCheck = await collectReadyFacts(input(normalRules({ 'gh pr view': ok(prJson({}, null)) })));
        expect(prOf(noCheck).ci).toBe('missing');
    });

    it('lets the latest CI verdict run at the head decide: an old failure under a newer success passes (draft to ready)', async () => {
        const ci = async (...checks: unknown[]) =>
            prOf(await collectReadyFacts(input(normalRules({ 'gh pr view': withRollup(checks) })))).ci;
        expect(await ci(verdict('COMPLETED', 'FAILURE', T0), verdict('COMPLETED', 'SUCCESS', T1))).toBe('success');
        expect(await ci(verdict('COMPLETED', 'SUCCESS', T1), verdict('COMPLETED', 'FAILURE', T0))).toBe('success');
        expect(await ci(verdict('COMPLETED', 'SUCCESS', T0), verdict('COMPLETED', 'FAILURE', T1))).toBe('failure');
        expect(await ci(verdict('COMPLETED', 'SUCCESS', T0), verdict('IN_PROGRESS', '', T1))).toBe('pending');
    });

    // `gh` prints a queued run's missing `startedAt` as Go's zero time, so ordering by time alone would sort a queued
    // rerun oldest and let the older success decide.
    it('reads pending while any CI verdict run at the head is incomplete, whatever its start time says', async () => {
        const ci = async (...checks: unknown[]) =>
            prOf(await collectReadyFacts(input(normalRules({ 'gh pr view': withRollup(checks) })))).ci;
        const queued = verdict('QUEUED', '', '0001-01-01T00:00:00Z');

        expect(await ci(verdict('COMPLETED', 'SUCCESS', T1), queued)).toBe('pending');
        expect(await ci(verdict('IN_PROGRESS', '', T0), verdict('COMPLETED', 'SUCCESS', T1))).toBe('pending');
    });

    it('reads a CI verdict entry with no status as pending, never as its conclusion', async () => {
        const noStatus = { name: 'ci / CI verdict', conclusion: 'SUCCESS', startedAt: T0 };
        const facts = await collectReadyFacts(input(normalRules({ 'gh pr view': withRollup([noStatus]) })));

        expect(prOf(facts).ci).toBe('pending');
    });

    it('reads a CI verdict it cannot order as an error: equal start times, a missing time, a time that is no date', async () => {
        const ci = async (...checks: unknown[]) =>
            prOf(await collectReadyFacts(input(normalRules({ 'gh pr view': withRollup(checks) })))).ci;
        expect(await ci(verdict('COMPLETED', 'SUCCESS', T0), verdict('COMPLETED', 'SUCCESS', T0))).toBe('unordered');
        expect(await ci(verdict('COMPLETED', 'SUCCESS', null))).toBe('unordered');
        expect(await ci(verdict('COMPLETED', 'SUCCESS', 'not a date'))).toBe('unordered');
    });

    it('reads a PR answer with no check rollup at all as a CI error, never as a missing check', async () => {
        const noRollup = { ...(JSON.parse(prJson()) as Record<string, unknown>), statusCheckRollup: undefined };
        const facts = await collectReadyFacts(input(normalRules({ 'gh pr view': ok(JSON.stringify(noRollup)) })));
        expect(prOf(facts).ci).toBe('unreadable');
    });

    it('does not take another check that merely ends in "CI verdict" for the CI verdict', async () => {
        const rollup = [{ name: 'other CI verdict', status: 'COMPLETED', conclusion: 'SUCCESS' }];
        const facts = await collectReadyFacts(input(normalRules({ 'gh pr view': withRollup(rollup) })));
        expect(prOf(facts).ci).toBe('missing');
    });

    it('reads dirty when git status prints anything', async () => {
        const facts = await collectReadyFacts(input(normalRules({ 'git status --porcelain': ok(' M a.ts\n') })));
        expect(facts.git).toMatchObject({ kind: 'ok', dirty: true });
    });

    it('reads a failed fetch of the base commit as failed', async () => {
        const facts = await collectReadyFacts(
            input(normalRules({ [`git fetch origin ${BASE}`]: fail('fatal: unable to access') })),
        );
        expect(prOf(facts).fetch).toBe('failed');
    });

    it('reads a git failure as an error fact, never throws, and then asks GitHub nothing', async () => {
        for (const rule of ['git rev-parse HEAD', 'git status --porcelain']) {
            const seen: string[] = [];
            const facts = await collectReadyFacts({
                ...input(normalRules({ [rule]: fail('fatal: not a git repository') })),
                exec: recordCalls(seen, normalRules({ [rule]: fail('fatal: not a git repository') })),
            });
            expect(facts.git).toHaveProperty('kind', 'error');
            expect(facts.git).toHaveProperty('detail', expect.stringContaining('not a git repository'));
            expect(facts).toMatchObject({ pr: { kind: 'notAsked' } });
            expect(seen.some((line) => line.startsWith('gh '))).toBe(false);
        }
    });

    it('reads a detached HEAD (symbolic-ref exits 1) as detached, and asks GitHub nothing', async () => {
        const seen: string[] = [];
        const rules = normalRules({ 'git symbolic-ref --quiet HEAD': fail('', 1) });
        const facts = await collectReadyFacts({ ...input(rules), exec: recordCalls(seen, rules) });
        expect(facts.git).toMatchObject({ kind: 'ok', detached: true });
        expect(facts).toMatchObject({ pr: { kind: 'notAsked' } });
        expect(seen.some((line) => line.startsWith('gh '))).toBe(false);
    });

    it('reads a symbolic-ref that fails for another reason as a git error, not as a branch', async () => {
        const facts = await collectReadyFacts(
            input(normalRules({ 'git symbolic-ref --quiet HEAD': fail('fatal: bad', 128) })),
        );
        expect(facts.git.kind).toBe('error');
    });

    it('fetches the base commit before anything else reads the merge base', async () => {
        const calls: string[] = [];
        const rules = normalRules();
        await collectReadyFacts({ ...input(rules), exec: recordCalls(calls, rules) });
        expect(calls.findIndex((line) => line.startsWith('git fetch'))).toBeGreaterThan(
            calls.findIndex((line) => line.startsWith('gh pr view')),
        );
        expect(calls.some((line) => line.startsWith('git merge-base'))).toBe(false);
    });

    it('reads no changed files for a PR that is not a draft, even when the run names one flow', async () => {
        // mutant: the draft check dropped, so a non-draft asks git for the merge base too
        const calls: string[] = [];
        const rules = normalRules();
        const facts = await collectReadyFacts({
            ...input(rules, { flows: ['recipes/a'] }),
            exec: recordCalls(calls, rules),
        });

        expect(prOf(facts).changedFiles).toBe('notNeeded');
        expect(calls.some((line) => line.startsWith('git merge-base'))).toBe(false);
    });

    it("keeps the tool's own words as the cause of a failed gh or git call, and names the exit code when it has none", async () => {
        const gh = await collectReadyFacts(input(normalRules({ 'gh pr view': fail('HTTP 502: bad gateway') })));
        const ghSilent = await collectReadyFacts(input(normalRules({ 'gh pr view': fail('', 4) })));
        const git = await collectReadyFacts(input(normalRules({ 'git rev-parse HEAD': fail('', 128) })));

        expect(gh).toMatchObject({ pr: { kind: 'error', detail: 'HTTP 502: bad gateway' } });
        expect(ghSilent).toMatchObject({ pr: { kind: 'error', detail: 'gh exited 4' } });
        expect(git).toMatchObject({ git: { kind: 'error', detail: 'rev-parse HEAD: git exited 128' } });
    });

    it('carries the stderr of a failed git read into its error detail', async () => {
        const facts = await collectReadyFacts(
            input(normalRules({ 'git rev-parse HEAD': fail('fatal: not a git repository\n', 128) })),
        );

        expect(facts).toMatchObject({
            git: { kind: 'error', detail: 'rev-parse HEAD: fatal: not a git repository' },
        });
    });

    it('reports a draft that names one flow: its file and the files the branch changed, and decides nothing', async () => {
        const rules = normalRules({
            'gh pr view': ok(prJson({ isDraft: true })),
            [`git merge-base ${BASE} HEAD`]: ok(`${'c'.repeat(40)}\n`),
            [`git diff --name-only ${'c'.repeat(40)} HEAD`]: ok('.maestro/recipes/saveRecipe.yaml\nREADME.md\n'),
        });
        const one = prOf(await collectReadyFacts(input(rules, { flows: ['recipes/saveRecipe'] })));
        expect(one.namedFlowFile).toBe('.maestro/recipes/saveRecipe.yaml');
        expect(one.changedFiles).toEqual(['.maestro/recipes/saveRecipe.yaml', 'README.md', '']);
        const two = prOf(await collectReadyFacts(input(rules, { flows: ['recipes/saveRecipe', 'recipes/other'] })));
        expect(two.namedFlowFile).toBeUndefined();
        const none = prOf(await collectReadyFacts(input(rules, { flows: undefined })));
        expect(none.namedFlowFile).toBeUndefined();
        expect(none.changedFiles).toBe('notNeeded');
    });

    it('reads the changed files as unreadable when the base commit could not be fetched', async () => {
        const rules = normalRules({
            'gh pr view': ok(prJson({ isDraft: true })),
            [`git fetch origin ${BASE}`]: fail('fatal: unable to access'),
        });
        const facts = await collectReadyFacts(input(rules, { flows: ['recipes/saveRecipe'] }));
        expect(prOf(facts).changedFiles).toBe('unreadable');
    });

    it('reads no diff for a PR that is ready: only a draft that names one flow needs it', async () => {
        const seen: string[] = [];
        const rules = normalRules();
        await collectReadyFacts({ ...input(rules, { flows: ['recipes/saveRecipe'] }), exec: recordCalls(seen, rules) });
        expect(seen.some((line) => line.startsWith('git diff'))).toBe(false);
    });

    it('reads the changed files as unread when the diff cannot be read', async () => {
        const rules = normalRules({
            'gh pr view': ok(prJson({ isDraft: true })),
            [`git merge-base ${BASE} HEAD`]: fail('fatal: no merge base'),
        });
        const facts = await collectReadyFacts(input(rules, { flows: ['recipes/saveRecipe'] }));
        expect(prOf(facts).changedFiles).toBe('unreadable');
    });

    it('carries GITHUB_ACTIONS and TURBO_SCM_BASE from the environment', async () => {
        const facts = await collectReadyFacts(
            input(normalRules(), { env: { GITHUB_ACTIONS: 'true', TURBO_SCM_BASE: 'HEAD~1' } }),
        );
        expect(facts).toMatchObject({ run: 'normal', inCi: true, turboScmBase: 'HEAD~1' });
        const none = await collectReadyFacts(input(normalRules()));
        expect(none).toMatchObject({ inCi: false, turboScmBase: undefined });
    });
});

describe('collectReadyFacts, a diagnosis run', () => {
    const diagnosisEnv = { MAESTRO_DIAGNOSIS: 'bisect' };
    const rules = (over: Record<string, ExecResult> = {}): Record<string, ExecResult> => ({
        'git rev-parse HEAD': ok(`${HEAD}\n`),
        'git status --porcelain': ok(''),
        'git symbolic-ref --quiet HEAD': ok('refs/heads/main\n'),
        'git fetch origin main': ok(),
        'git merge-base --is-ancestor HEAD origin/main': ok(),
        ...over,
    });

    it('asks no gh question, fetches origin/main and reads the ancestry', async () => {
        const calls: string[] = [];
        const facts = await collectReadyFacts({
            ...input(rules(), { env: diagnosisEnv }),
            exec: recordCalls(calls, rules()),
        });
        expect(calls.some((line) => line.startsWith('gh '))).toBe(false);
        expect(facts).toMatchObject({ run: 'diagnosis', reason: 'bisect', fetch: 'ok', onOriginMain: true });
    });

    it('a set but empty MAESTRO_DIAGNOSIS still asks for a diagnosis run, with an empty reason', async () => {
        const facts = await collectReadyFacts(input(rules(), { env: { MAESTRO_DIAGNOSIS: '' } }));
        expect(facts).toMatchObject({ run: 'diagnosis', reason: '' });
    });

    it('fetches origin/main into the remote-tracking ref the ancestry check then reads', async () => {
        const seen: string[] = [];
        await collectReadyFacts({ ...input(rules(), { env: diagnosisEnv }), exec: recordCalls(seen, rules()) });
        expect(seen).toContain('git fetch origin main:refs/remotes/origin/main');
    });

    it('D1: reads a commit that is not an ancestor of origin/main as not on main', async () => {
        const facts = await collectReadyFacts(
            input(rules({ 'git merge-base --is-ancestor HEAD origin/main': fail('', 1) }), { env: diagnosisEnv }),
        );
        expect(facts).toMatchObject({ onOriginMain: false, fetch: 'ok' });
    });

    it('D2: tests the fetched origin/main, never the local main', async () => {
        const seen: string[] = [];
        await collectReadyFacts({ ...input(rules(), { env: diagnosisEnv }), exec: recordCalls(seen, rules()) });
        const ancestry = seen.find((line) => line.includes('--is-ancestor')) ?? '';
        expect(ancestry.split(' ').slice(-2)).toEqual(['HEAD', 'origin/main']);
        expect(seen.findIndex((line) => line.startsWith('git fetch origin main'))).toBeLessThan(
            seen.findIndex((line) => line.includes('--is-ancestor')),
        );
    });

    it('reads a failed fetch of origin/main as failed, and then the commit is not on main', async () => {
        const facts = await collectReadyFacts(
            input(rules({ 'git fetch origin main': fail('fatal: unable to access') }), { env: diagnosisEnv }),
        );
        expect(facts).toMatchObject({ fetch: 'failed', onOriginMain: false });
    });

    it('reads an ancestry check that errors (not 0 or 1) as not on main', async () => {
        const facts = await collectReadyFacts(
            input(rules({ 'git merge-base --is-ancestor HEAD origin/main': fail('fatal: bad object', 128) }), {
                env: diagnosisEnv,
            }),
        );
        expect(facts).toMatchObject({ onOriginMain: false });
    });
});

describe('readTree', () => {
    it('reads a status of only a newline as clean', async () => {
        const rules = normalRules({ 'git status --porcelain': ok('\n') });

        expect(await readTree({ exec: exec(rules) })).toEqual({ kind: 'ok', head: HEAD, dirty: false });
    });
});

describe('mergeBaseOf', () => {
    const answering = (code: number, stdout: string) => ({ exec: () => Promise.resolve({ code, stdout, stderr: '' }) });

    it('takes what git prints only when it is a commit', async () => {
        const commit = 'c'.repeat(40);

        await expect(mergeBaseOf(answering(0, `${commit}\n`), 'base', 'HEAD')).resolves.toBe(commit);
        await expect(mergeBaseOf(answering(0, 'garbage\n'), 'base', 'HEAD')).resolves.toBeUndefined();
        await expect(mergeBaseOf(answering(1, `${commit}\n`), 'base', 'HEAD')).resolves.toBeUndefined();
    });
});
