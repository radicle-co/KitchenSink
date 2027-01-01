// @vitest-environment node
/**
 * `.github/scripts/ciVerdict.sh` — the decision behind `_ci.yml`'s `CI verdict` job, the ONE stable check name
 * a branch ruleset can require (owner ruling 2026-10-16: `main` takes pull requests with green CI only).
 *
 * Run as the real script over `needs`-context shapes. The rule is the owner's 2026-10-03 one: a check may skip
 * ONLY when it depends on the sandbox, so a skipped job outside the sandbox list is a failure — a skip claims
 * nothing, and a green over a job that never ran claims something false.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { repoRoot } from './serviceSources.js';

const SCRIPT = path.join(repoRoot, '.github/scripts/ciVerdict.sh');

type Result = 'success' | 'failure' | 'cancelled' | 'skipped';

/** A `needs` context as GitHub renders it: each job id maps to an object carrying its `result`. */
const needs = (results: Record<string, Result | undefined>, gate?: Gate): string =>
    JSON.stringify(
        Object.fromEntries(
            Object.entries(gate === undefined ? results : { 'sandbox-status': 'success' as const, ...results }).map(
                ([id, result]) => [id, { result, outputs: id === 'sandbox-status' ? (gate ?? {}) : {} }],
            ),
        ),
    );

/** What `sandbox-status` answered. */
interface Gate {
    readonly branch?: string;
    readonly asked?: string;
    readonly must?: string;
}

const DOWN: Gate = { branch: 'skip', asked: 'false', must: 'false' };

/**
 * Run the script.
 *
 * @param needsJson - The `needs` context, as the workflow passes it through `env:`.
 * @param maySkip - The space-separated sandbox list.
 * @returns Exit status, combined output and the job summary it wrote.
 * @sideEffect Writes a temp directory.
 */
function run(
    needsJson: string | undefined,
    maySkip: string | undefined,
): { readonly status: number | null; readonly out: string; readonly summary: string } {
    const directory = mkdtempSync(path.join(tmpdir(), 'ci-verdict-'));
    const summaryFile = path.join(directory, 'summary');

    writeFileSync(summaryFile, '');

    const result = spawnSync('bash', [SCRIPT], {
        encoding: 'utf8',
        env: {
            PATH: process.env['PATH'] ?? '',
            GITHUB_STEP_SUMMARY: summaryFile,
            ...(needsJson === undefined ? {} : { NEEDS_JSON: needsJson }),
            ...(maySkip === undefined ? {} : { SANDBOX_MAY_SKIP: maySkip }),
        },
    });

    return {
        status: result.status,
        out: `${result.stdout}${result.stderr}`,
        summary: readFileSync(summaryFile, 'utf8'),
    };
}

const LIST = 'deploy-preview preview-address wait-identity-deploy mobile-app-build deployed-tiers';

describe('ciVerdict.sh', () => {
    it.each([
        ['every job succeeded', { lint: 'success', test: 'success', 'deploy-preview': 'success' }, 0],
        ['a sandbox job skipped (sandbox down)', { lint: 'success', 'deploy-preview': 'skipped' }, 0],
        ['every sandbox job skipped', { lint: 'success', 'deploy-preview': 'skipped', 'deployed-tiers': 'skipped' }, 0],
        ['one job failed', { lint: 'failure', test: 'success' }, 1],
        ['a sandbox job failed', { lint: 'success', 'deploy-preview': 'failure' }, 1],
        ['one job was cancelled', { lint: 'success', test: 'cancelled' }, 1],
        ['a job that does NOT depend on the sandbox was skipped', { lint: 'skipped', test: 'success' }, 1],
        ['a skip hides behind a sandbox skip', { lint: 'skipped', 'deploy-preview': 'skipped' }, 1],
        ['a failure beside an allowed skip', { lint: 'failure', 'deploy-preview': 'skipped' }, 1],
    ] as const)('%s', (_name, results, status) => {
        expect(run(needs(results, DOWN), LIST).status).toBe(status);
    });

    it('names every job and its result in the log AND the job summary, and says why it failed', () => {
        const { out, summary } = run(
            needs({ lint: 'skipped', test: 'success', 'deploy-preview': 'skipped' }, DOWN),
            LIST,
        );

        for (const text of [out, summary]) {
            expect(text).toContain('lint');
            expect(text).toContain('test');
            expect(text).toContain('deploy-preview');
            expect(text).toContain('skipped');
        }

        expect(out).toMatch(/lint.*does not depend on the sandbox/);
    });

    it('treats an unknown or missing result as a failure — only success and skipped are green', () => {
        expect(run(needs({ lint: undefined }), LIST).status).toBe(1);
        expect(run('{"lint":{"result":"neutral"}}', LIST).status).toBe(1);
    });

    it('fails CLOSED on unusable input — an empty needs set would otherwise be a vacuous pass', () => {
        expect(run('{}', LIST).status).not.toBe(0);
        expect(run('not json', LIST).status).not.toBe(0);
        expect(run(undefined, LIST).status).not.toBe(0);
    });

    it('with no sandbox list, any skip fails', () => {
        expect(run(needs({ lint: 'success', 'deploy-preview': 'skipped' }, DOWN), '').status).toBe(1);
    });
});

const PREVIEW_JOBS = LIST.split(' ');

const UP_ASKED: Gate = { branch: 'run', asked: 'true', must: 'false' };
const UP_NOT_ASKED: Gate = { branch: 'run', asked: 'false', must: 'false' };
const UP_MUST_ASK: Gate = { branch: 'run', asked: 'false', must: 'true' };

/** The verdict when exactly these preview jobs were skipped and everything else succeeded. */
const skipping = (jobs: readonly string[], gate: Gate | undefined): ReturnType<typeof run> =>
    run(
        needs(
            {
                lint: 'success',
                ...Object.fromEntries(PREVIEW_JOBS.map((id) => [id, jobs.includes(id) ? 'skipped' : 'success'])),
            },
            gate,
        ),
        LIST,
    );

describe('ciVerdict.sh: which preview job may skip, by what `sandbox-status` answered', () => {
    const states: readonly (readonly [string, Gate | undefined, readonly string[]])[] = [
        ['the sandbox is down', DOWN, PREVIEW_JOBS],
        ['up, asked', UP_ASKED, ['mobile-app-build']],
        ['up, asked and had to', { branch: 'run', asked: 'true', must: 'true' }, ['mobile-app-build']],
        ['the sandbox down on a PR that must ask', { branch: 'skip', asked: 'false', must: 'true' }, PREVIEW_JOBS],
        ['up, not asked', UP_NOT_ASKED, ['preview-address', 'mobile-app-build']],
        ['up, not asked but must', UP_MUST_ASK, ['mobile-app-build']],
        ['no `sandbox-status` at all', undefined, []],
        ['an empty branch', { branch: '', asked: 'false', must: 'false' }, []],
        ['an empty asked', { branch: 'run', asked: '', must: 'false' }, []],
        ['asked = True', { branch: 'run', asked: 'True', must: 'false' }, []],
        ['asked = yes', { branch: 'run', asked: 'yes', must: 'false' }, []],
        ['an empty must', { branch: 'run', asked: 'false', must: '' }, []],
    ];

    it.each(states.flatMap(([state, gate, may]) => PREVIEW_JOBS.map((job) => [state, job, gate, may] as const)))(
        '%s: a skipped %s',
        (_state, job, gate, may) => {
            expect(skipping([job], gate).status).toBe(may.includes(job) ? 0 : 1);
        },
    );

    it('is green for the usual pull request: up, nobody asked, the address and the phone apps skipped', () => {
        expect(skipping(['preview-address', 'mobile-app-build'], UP_NOT_ASKED).status).toBe(0);
    });

    it('says to add the label when a pull request that must ask did not, and fails once', () => {
        const { status, out } = skipping(['preview-address', 'mobile-app-build'], UP_MUST_ASK);

        expect(status).toBe(1);
        expect(out).toMatch(
            /preview-address.*add the label `preview`, then push, or re-run Sandbox Web Preview Route and then the job "Is the sandbox up\?"/u,
        );
        expect(out).toContain('1 job(s) not green');
    });

    it.each(
        (['failure', 'cancelled'] as const).flatMap((result) =>
            [DOWN, UP_ASKED, UP_NOT_ASKED].map((gate) => [result, gate.branch, gate.asked, gate] as const),
        ),
    )('fails for an address that ended in %s (branch=%s, asked=%s)', (result, _branch, _asked, gate) => {
        expect(run(needs({ 'preview-address': result }, gate), LIST).status).toBe(1);
    });

    it('says what did not run when the address was skipped because nobody asked', () => {
        expect(skipping(['preview-address'], UP_NOT_ASKED).summary).toContain(
            'no preview was asked for, so no test ran against a deployed website',
        );
    });

    it('names the label as the reason when the phone build was skipped because nobody asked', () => {
        const { summary } = skipping(['mobile-app-build'], UP_NOT_ASKED);

        expect(summary).toContain('no preview was asked for');
        expect(summary).not.toContain('depends on the sandbox');
    });

    it.each([
        ['depends on the sandbox', 'no preview was asked for', DOWN],
        ['no preview was asked for', 'depends on the sandbox', UP_NOT_ASKED],
    ] as const)('names the reason of a skip: %s', (reason, other, gate) => {
        const { summary } = skipping(['preview-address'], gate);

        expect(summary).toContain(reason);
        expect(summary).not.toContain(other);
    });
});
