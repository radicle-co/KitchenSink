// @vitest-environment node
/**
 * Repo-wide guard: **a push to a pull request branch makes Vercel build nothing by itself; `main` builds.**
 *
 * The Vercel plan allows a fixed number of deployments a day for the whole team, and cancelled builds count, so
 * `ignoreCommand` cannot save any. `git.deploymentEnabled` in `vercel.json` stops the deployment from being made.
 * A pull request that asks (the label `preview`, read by `previewAsked.sh`) gets its preview from CI, and only then do
 * the workflows wait for one.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { minimatch } from 'minimatch';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { evaluateCondition } from './workflowExpression.js';
import { scalarText } from './workflowScalar.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const VERCEL_JSON = path.join(repoRoot, 'packages/apps/commise/web/vercel.json');

/** Vercel's rule: no matching pattern builds, and among the matching patterns one `true` wins. */
function buildsOnPush(branch: string): boolean {
    const { git } = JSON.parse(readFileSync(VERCEL_JSON, 'utf8')) as {
        readonly git?: { readonly deploymentEnabled?: Readonly<Record<string, boolean>> };
    };
    const matching = Object.entries(git?.deploymentEnabled ?? {}).filter(([pattern]) => minimatch(branch, pattern));

    return matching.length === 0 || matching.some(([, enabled]) => enabled);
}

describe('vercel.json git.deploymentEnabled', () => {
    it('builds main', () => {
        expect(buildsOnPush('main')).toBe(true);
    });

    it.each(['x', 'fix/x', 'dependabot/npm/x', 'main-fix', 'release/main', 'main/hotfix'])(
        'builds nothing for a push to %s',
        (branch) => {
            expect(buildsOnPush(branch)).toBe(false);
        },
    );
});

interface Step {
    readonly id?: string;
    readonly name?: string;
    readonly if?: string;
    readonly run?: string;
    readonly env?: Readonly<Record<string, string>>;
}

interface Job {
    readonly needs?: string | readonly string[];
    readonly if?: string;
    readonly permissions?: Readonly<Record<string, string>>;
    readonly outputs?: Readonly<Record<string, string>>;
    readonly steps?: readonly Step[];
}

const job = (file: string, id: string): Job => {
    const { jobs } = parse(readFileSync(path.join(repoRoot, '.github/workflows', file), 'utf8')) as {
        readonly jobs: Readonly<Record<string, Job | undefined>>;
    };

    return jobs[id] ?? {};
};

/** Whether the condition holds, each atom being true exactly when it is listed. An unlisted atom throws. */
function holds(condition: string | undefined, facts: Readonly<Partial<Record<string, boolean>>>): boolean {
    return (
        evaluateCondition(scalarText(condition ?? ''), (atom) => {
            const fact = facts[atom];

            if (fact === undefined) {
                throw new Error(`unmodelled term: ${atom}`);
            }

            return fact ? 'true' : 'false';
        }) === 'true'
    );
}

/** The whole command: nothing after the redirect, so a `|| true` cannot swallow a failed read. */
const scriptCall = (pr: string): string =>
    `bash .github/scripts/previewAsked.sh "$GITHUB_REPOSITORY" "$${pr}" >>"$GITHUB_OUTPUT"`;

describe('sandbox-web-preview.yml builds only for a pull request that asks', () => {
    const route = job('sandbox-web-preview.yml', 'route');
    const step = (name: string): Step => route.steps?.find((candidate) => candidate.name?.startsWith(name)) ?? {};
    const asked = route.steps?.find((candidate) => candidate.id === 'asked');

    it('asks the script, and may read the pull request', () => {
        expect(asked?.run).toBe(scriptCall('PR_NUMBER'));
        expect(route.permissions?.['pull-requests']).toBe('read');
    });

    it.each([
        'Publish sandbox preview deployment',
        "Deploy this PR's Vercel preview",
        'Wait for the Vercel preview',
        'Register preview route',
    ])('runs "%s" only when asked', (name) => {
        const facts = {
            "github.event.action != 'closed'": true,
            "steps.aws.outputs.authenticated == 'true'": true,
            "steps.kvs.outputs.found == 'true'": true,
            "steps.asked.outputs.asked == 'true'": true,
        };

        expect(holds(step(name).if, facts)).toBe(true);
        expect(holds(step(name).if, { ...facts, "steps.asked.outputs.asked == 'true'": false })).toBe(false);
    });

    it.each(['Deactivate path-routed preview', 'Deregister preview route'])(
        'runs "%s" on close, asked or not',
        (name) => {
            expect(step(name).if).toContain("github.event.action == 'closed'");
            expect(step(name).if).not.toContain('asked');
        },
    );

    it('deploys the head commit on every push of an asking pull request, not only when it opens', () => {
        const deploy = step("Deploy this PR's Vercel preview");

        expect(deploy.if).not.toContain("'opened'");
        expect(deploy.run).toContain('sha: $sha');
    });
});

describe('Sandbox Up publishes the web address only for a pull request that asks', () => {
    const up = (id: string): Job => job('sandboxUp.yml', id);

    it('asks the script in `start`', () => {
        expect(up('start').steps?.find((candidate) => candidate.id === 'asked')?.run).toBe(scriptCall('PR'));
        expect(up('start').outputs?.['asked']).toBe('${{ steps.asked.outputs.asked }}');
    });

    it('waits for the address only when asked', () => {
        const facts = {
            "github.event_name == 'workflow_dispatch'": true,
            "needs.start.outputs.asked == 'true'": true,
        };

        expect(holds(up('domain').if, facts)).toBe(true);
        expect(holds(up('domain').if, { ...facts, "needs.start.outputs.asked == 'true'": false })).toBe(false);
    });

    it.each(['start', 'identity', 'preview'])('starts the services (%s) with or without the label', (id) => {
        expect(up(id).if).not.toContain('asked');
    });

    it.each([
        ['success', false, true],
        ['success', true, true],
        ['skipped', true, true],
        ['skipped', false, false],
        ['failure', true, false],
        ['cancelled', true, false],
    ] as const)('verifies after `domain` ended in %s, nobody asked: %s', (domain, nobodyAsked, runs) => {
        const facts = (failed?: string): Readonly<Record<string, boolean>> => ({
            'cancelled()': false,
            "github.event_name == 'workflow_dispatch'": true,
            "needs.start.result == 'success'": failed !== 'start',
            "needs.identity.result == 'success'": failed !== 'identity',
            "needs.preview.result == 'success'": failed !== 'preview',
            "needs.domain.result == 'success'": domain === 'success',
            "needs.domain.result == 'skipped'": domain === 'skipped',
            "needs.start.outputs.asked == 'false'": nobodyAsked,
        });

        expect(holds(up('verify').if, facts())).toBe(runs);

        for (const other of ['start', 'identity', 'preview']) {
            expect(holds(up('verify').if, facts(other))).toBe(false);
        }
    });
});

describe('_ci.yml reads the answer for its own jobs', () => {
    const status = job('_ci.yml', 'sandbox-status');
    const step = status.steps?.find((candidate) => candidate.id === 'preview');

    it('asks the script about this pull request, and may read it', () => {
        expect(step?.run).toBe(scriptCall('PR'));
        expect(step?.if).toBeUndefined();
        expect(step?.env?.['PR']).toBe('${{ github.event.pull_request.number }}');
        expect(step?.env?.['GH_TOKEN']).toBe('${{ github.token }}');
        expect(status.permissions?.['pull-requests']).toBe('read');
    });

    it.each(['asked', 'must'])('gives `%s` on under its own name', (name) => {
        expect(status.outputs?.[name]).toBe(`\${{ steps.preview.outputs.${name} }}`);
    });

    it('publishes the address only for an asked preview, with the sandbox up', () => {
        const facts = {
            "needs.sandbox-status.outputs.branch == 'run'": true,
            "needs.sandbox-status.outputs.asked == 'true'": true,
            "github.event_name == 'pull_request'": true,
            "needs.resolve-sandbox.outputs.stage != ''": true,
        };
        const condition = job('_ci.yml', 'preview-address').if;

        expect(holds(condition, facts)).toBe(true);

        for (const atom of Object.keys(facts)) {
            expect(holds(condition, { ...facts, [atom]: false })).toBe(false);
        }
    });
});
