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
        readonly jobs: Readonly<Record<string, Job>>;
    };

    return jobs[id] ?? {};
};

const flat = (condition: string | undefined): string => scalarText(condition ?? '').replace(/\s+/gu, ' ');

const SCRIPT_CALL = /bash \.github\/scripts\/previewAsked\.sh .*>>\s*"\$GITHUB_OUTPUT"/u;

describe('sandbox-web-preview.yml builds only for a pull request that asks', () => {
    const route = job('sandbox-web-preview.yml', 'route');
    const step = (name: string): Step => route.steps?.find((candidate) => candidate.name?.startsWith(name)) ?? {};
    const asked = route.steps?.find((candidate) => candidate.id === 'asked');

    it('asks the script, and may read the pull request', () => {
        expect(asked?.run).toMatch(SCRIPT_CALL);
        expect(route.permissions?.['pull-requests']).toBe('read');
    });

    it.each([
        'Publish sandbox preview deployment',
        "Deploy this PR's Vercel preview",
        'Wait for the Vercel preview',
        'Register preview route',
    ])('runs "%s" only when asked', (name) => {
        expect(flat(step(name).if)).toContain("steps.asked.outputs.asked == 'true'");
    });

    it.each(['Deactivate path-routed preview', 'Deregister preview route'])(
        'runs "%s" on close, asked or not',
        (name) => {
            expect(flat(step(name).if)).toContain("github.event.action == 'closed'");
            expect(flat(step(name).if)).not.toContain('asked');
        },
    );

    it('deploys the head commit on every push of an asking pull request, not only when it opens', () => {
        const deploy = step("Deploy this PR's Vercel preview");

        expect(flat(deploy.if)).not.toContain("'opened'");
        expect(deploy.run).toContain('sha: $sha');
    });
});

describe('Sandbox Up publishes the web address only for a pull request that asks', () => {
    const up = (id: string): Job => job('sandboxUp.yml', id);

    it('asks the script in `start`', () => {
        expect(up('start').steps?.find((candidate) => candidate.id === 'asked')?.run).toMatch(SCRIPT_CALL);
        expect(up('start').outputs?.['asked']).toBe('${{ steps.asked.outputs.asked }}');
    });

    it('waits for the address only when asked', () => {
        expect(flat(up('domain').if)).toContain("needs.start.outputs.asked == 'true'");
    });

    it.each(['start', 'identity', 'preview'])('starts the services (%s) with or without the label', (id) => {
        expect(flat(up(id).if)).not.toContain('asked');
    });

    it('still verifies when the address was skipped because nobody asked, and never past a failed one', () => {
        const condition = flat(up('verify').if);

        expect(condition).toContain('!cancelled()');

        for (const needed of ['start', 'identity', 'preview']) {
            expect(condition).toContain(`needs.${needed}.result == 'success'`);
        }

        expect(condition).toContain(
            "(needs.domain.result == 'success' || (needs.domain.result == 'skipped' && needs.start.outputs.asked == 'false'))",
        );
    });
});
