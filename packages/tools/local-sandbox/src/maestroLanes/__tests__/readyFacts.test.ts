/**
 * The facts adapter behind the ready gate: every `gh` and `git` answer becomes a fact, and anything it cannot read
 * becomes an `error` or `failed` fact, never a ready one. A fake exec stands in for the two tools.
 */
import { describe, expect, it } from 'vitest';

import { collectReadyFacts, type ExecResult, type ReadyFactsInput } from '../readyFacts.js';

const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const ok = (stdout = ''): ExecResult => ({ code: 0, stdout, stderr: '' });
const fail = (stderr: string, code = 1): ExecResult => ({ code, stdout: '', stderr });

const prJson = (over: Record<string, unknown> = {}, ciConclusion: string | null = 'SUCCESS'): string =>
    JSON.stringify({
        state: 'OPEN',
        isDraft: false,
        headRefOid: HEAD,
        baseRefOid: BASE,
        statusCheckRollup:
            ciConclusion === null
                ? [{ name: 'GATE', conclusion: 'SUCCESS' }]
                : [
                      { name: 'GATE', conclusion: 'SUCCESS' },
                      { name: 'ci / CI verdict', status: 'COMPLETED', conclusion: ciConclusion },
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

describe('collectReadyFacts, a normal run', () => {
    it('reads an open PR at its head with a passed CI verdict, a clean tree and a fetched base', async () => {
        const facts = await collectReadyFacts(input(normalRules()));
        expect(facts).toMatchObject({
            inCi: false,
            pr: { kind: 'found', state: 'OPEN', isDraft: false, headRefOid: HEAD },
            ci: 'success',
            localHead: HEAD,
            dirty: false,
            fetch: 'ok',
        });
    });

    it('reads no PR when gh says there is none', async () => {
        const facts = await collectReadyFacts(
            input(normalRules({ 'gh pr view': fail('no pull requests found for branch "x"') })),
        );
        expect(facts.pr).toEqual({ kind: 'none' });
    });

    it('reads no PR for a branch that was never pushed (gh finds no remote for it)', async () => {
        const facts = await collectReadyFacts(
            input(normalRules({ 'gh pr view': fail('no remote for "eng29/x@{push}" found in "origin"') })),
        );
        expect(facts.pr).toEqual({ kind: 'none' });
    });

    it('reads an error, never a PR, when gh fails for any other reason (a gh error never reads as ready)', async () => {
        const facts = await collectReadyFacts(input(normalRules({ 'gh pr view': fail('HTTP 502: bad gateway') })));
        expect(facts.pr.kind).toBe('error');
    });

    it('reads an error when gh prints something that is not the expected JSON', async () => {
        for (const stdout of [
            '',
            'not json',
            '{"state":"OPEN"}',
            '{"state":"WEIRD","isDraft":false,"headRefOid":"x"}',
        ]) {
            const facts = await collectReadyFacts(input(normalRules({ 'gh pr view': ok(stdout) })));
            expect(facts.pr.kind).toBe('error');
        }
    });

    it('maps the CI verdict check: success, failure, pending, and missing when there is no such check', async () => {
        const ci = async (conclusion: string | null, status = 'COMPLETED') =>
            (
                await collectReadyFacts(
                    input(
                        normalRules({
                            'gh pr view': ok(
                                JSON.stringify({
                                    ...JSON.parse(prJson()),
                                    statusCheckRollup: [{ name: 'ci / CI verdict', status, conclusion }],
                                }),
                            ),
                        }),
                    ),
                )
            ).ci;
        expect(await ci('SUCCESS')).toBe('success');
        expect(await ci('FAILURE')).toBe('failure');
        expect(await ci('CANCELLED')).toBe('failure');
        expect(await ci('', 'IN_PROGRESS')).toBe('pending');
        expect(await ci('SKIPPED')).toBe('failure');
        const noCheck = await collectReadyFacts(input(normalRules({ 'gh pr view': ok(prJson({}, null)) })));
        expect(noCheck.ci).toBe('missing');
    });

    it('does not take another check that merely ends in "CI verdict" for the CI verdict', async () => {
        const rollup = [{ name: 'other CI verdict', status: 'COMPLETED', conclusion: 'SUCCESS' }];
        const facts = await collectReadyFacts(
            input(
                normalRules({
                    'gh pr view': ok(JSON.stringify({ ...JSON.parse(prJson()), statusCheckRollup: rollup })),
                }),
            ),
        );
        expect(facts.ci).toBe('missing');
    });

    it('reads dirty when git status prints anything', async () => {
        const facts = await collectReadyFacts(input(normalRules({ 'git status --porcelain': ok(' M a.ts\n') })));
        expect(facts.dirty).toBe(true);
    });

    it('reads a failed fetch of the base commit, and a failed read of the head or the tree as errors that refuse', async () => {
        const fetchFailed = await collectReadyFacts(
            input(normalRules({ [`git fetch origin ${BASE}`]: fail('fatal: unable to access') })),
        );
        expect(fetchFailed.fetch).toBe('failed');
        await expect(collectReadyFacts(input(normalRules({ 'git rev-parse HEAD': fail('fatal') })))).rejects.toThrow(
            /rev-parse/u,
        );
        await expect(
            collectReadyFacts(input(normalRules({ 'git status --porcelain': fail('fatal') }))),
        ).rejects.toThrow(/status/u);
    });

    it('fetches the base commit before anything else reads the merge base', async () => {
        const calls: string[] = [];
        const rules = normalRules();

        const recording = async (command: string, args: readonly string[]) => {
            calls.push([command, ...args].join(' '));

            return exec(rules)(command, args);
        };

        await collectReadyFacts({ ...input(rules), exec: recording });
        expect(calls.findIndex((line) => line.startsWith('git fetch'))).toBeGreaterThan(
            calls.findIndex((line) => line.startsWith('gh pr view')),
        );
        expect(calls.some((line) => line.startsWith('git merge-base'))).toBe(false);
    });

    it('reads the draft flow-file exception: one named flow whose file is in the merge-base diff', async () => {
        const rules = normalRules({
            'gh pr view': ok(prJson({ isDraft: true })),
            [`git merge-base ${BASE} HEAD`]: ok(`${'c'.repeat(40)}\n`),
            [`git diff --name-only ${'c'.repeat(40)} HEAD`]: ok('.maestro/recipes/saveRecipe.yaml\nREADME.md\n'),
        });
        const changed = await collectReadyFacts(input(rules, { flows: ['recipes/saveRecipe'] }));
        expect(changed.flowFileRun).toBe(true);
        const unchanged = await collectReadyFacts(input(rules, { flows: ['recipes/other'] }));
        expect(unchanged.flowFileRun).toBe(false);
        const two = await collectReadyFacts(input(rules, { flows: ['recipes/saveRecipe', 'recipes/other'] }));
        expect(two.flowFileRun).toBe(false);
        const none = await collectReadyFacts(input(rules, { flows: undefined }));
        expect(none.flowFileRun).toBe(false);
    });

    it('reads no exception for a PR that is ready: the exception is for drafts only', async () => {
        const rules = normalRules({
            [`git merge-base ${BASE} HEAD`]: ok(`${'c'.repeat(40)}\n`),
            [`git diff --name-only ${'c'.repeat(40)} HEAD`]: ok('.maestro/recipes/saveRecipe.yaml\n'),
        });
        expect((await collectReadyFacts(input(rules, { flows: ['recipes/saveRecipe'] }))).flowFileRun).toBe(false);
    });

    it('reads no exception when the diff cannot be read', async () => {
        const rules = normalRules({
            'gh pr view': ok(prJson({ isDraft: true })),
            [`git merge-base ${BASE} HEAD`]: fail('fatal: no merge base'),
        });
        const facts = await collectReadyFacts(input(rules, { flows: ['recipes/saveRecipe'] }));
        expect(facts.flowFileRun).toBe(false);
    });

    it('carries GITHUB_ACTIONS and TURBO_SCM_BASE and the diagnosis variable from the environment', async () => {
        const facts = await collectReadyFacts(
            input(normalRules(), {
                env: { GITHUB_ACTIONS: 'true', TURBO_SCM_BASE: 'HEAD~1', MAESTRO_DIAGNOSIS: ' bisect ' },
            }),
        );
        expect(facts).toMatchObject({
            inCi: true,
            turboScmBase: 'HEAD~1',
            diagnosisRequested: true,
            diagnosisReason: ' bisect ',
        });
        const none = await collectReadyFacts(input(normalRules()));
        expect(none).toMatchObject({ inCi: false, turboScmBase: undefined, diagnosisRequested: false });
    });
});

describe('collectReadyFacts, a diagnosis run', () => {
    const diagnosisEnv = { MAESTRO_DIAGNOSIS: 'bisect' };
    const rules = (over: Record<string, ExecResult> = {}): Record<string, ExecResult> => ({
        'git rev-parse HEAD': ok(`${HEAD}\n`),
        'git status --porcelain': ok(''),
        'git fetch origin main': ok(),
        'git merge-base --is-ancestor HEAD origin/main': ok(),
        ...over,
    });

    it('asks no gh question, fetches origin/main and reads the ancestry', async () => {
        const calls: string[] = [];

        const recording = async (command: string, args: readonly string[]) => {
            calls.push([command, ...args].join(' '));

            return exec(rules())(command, args);
        };

        const facts = await collectReadyFacts({ ...input(rules(), { env: diagnosisEnv }), exec: recording });
        expect(calls.some((line) => line.startsWith('gh '))).toBe(false);
        expect(facts).toMatchObject({ diagnosisRequested: true, fetch: 'ok', commitOnOriginMain: true });
    });

    it('a set but empty MAESTRO_DIAGNOSIS still asks for a diagnosis run, with no reason', async () => {
        const facts = await collectReadyFacts(input(rules(), { env: { MAESTRO_DIAGNOSIS: '' } }));
        expect(facts).toMatchObject({ diagnosisRequested: true, diagnosisReason: '' });
    });

    it('fetches origin/main into the remote-tracking ref the ancestry check then reads', async () => {
        const seen: string[] = [];

        const recording = recordCalls(seen, rules());

        await collectReadyFacts({ ...input(rules(), { env: diagnosisEnv }), exec: recording });
        expect(seen).toContain('git fetch origin main:refs/remotes/origin/main');
    });

    it('D1: reads a commit that is not an ancestor of origin/main as not on main', async () => {
        const facts = await collectReadyFacts(
            input(rules({ 'git merge-base --is-ancestor HEAD origin/main': fail('', 1) }), { env: diagnosisEnv }),
        );
        expect(facts.commitOnOriginMain).toBe(false);
        expect(facts.fetch).toBe('ok');
    });

    it('D2: tests the fetched origin/main, never the local main', async () => {
        const seen: string[] = [];

        const recording = recordCalls(seen, rules());

        await collectReadyFacts({ ...input(rules(), { env: diagnosisEnv }), exec: recording });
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
        expect(facts).toMatchObject({ fetch: 'failed', commitOnOriginMain: false });
    });

    it('reads an ancestry check that errors (not 0 or 1) as not on main', async () => {
        const facts = await collectReadyFacts(
            input(rules({ 'git merge-base --is-ancestor HEAD origin/main': fail('fatal: bad object', 128) }), {
                env: diagnosisEnv,
            }),
        );
        expect(facts.commitOnOriginMain).toBe(false);
    });
});
