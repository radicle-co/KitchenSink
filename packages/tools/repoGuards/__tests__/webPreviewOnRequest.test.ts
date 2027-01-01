// @vitest-environment node
/**
 * Repo-wide guard: **a push to a pull request branch makes Vercel build nothing by itself; `main` builds.**
 *
 * The Vercel plan allows a fixed number of deployments a day for the whole team, and cancelled builds count, so
 * `ignoreCommand` cannot save any. `git.deploymentEnabled` in `vercel.json` stops the deployment from being made.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { minimatch } from 'minimatch';
import { describe, expect, it } from 'vitest';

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
