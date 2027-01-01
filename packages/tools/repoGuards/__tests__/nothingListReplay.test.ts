/**
 * The new name rules never make a path select MORE than the planner did before them (SELECT-R12 item 4): a replay of
 * every path the merges of one month changed, against the old `classifyPath` read from git. It tests name rules only;
 * the import graph and the bundle check are not part of it.
 * When a web rule changes on purpose, delete the web case: it pins the planner of one past commit.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { classifyPath, DEVICE_WORKFLOWS } from '@kitchensink/e2e-plan/impactPolicy';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const repo = resolve(import.meta.dirname, '../../../..');

/** The planner as it was on main before these rules. */
const FROZEN = '4d22ae47e';
/** The first-parent merges replayed, oldest to newest. */
const RANGE = '0742d3acc^..27fe3205d';
/** The distinct paths of that range, so a shallow or rewritten history fails instead of proving less. */
const INPUT = { count: 9275, sha256: 'c86384dd91678d505465d576e194623931428e0468c3f62d93adeac070417901' };

type Kind = 'irrelevant' | 'global' | 'graph';

/** The folders the signed plan puts on the nothing-list, written apart from the code under test. */
const PLANNED_LIST = [
    /^(?:docs|specs|\.specify|\.claude|tooling)\//u,
    /^packages\/tools\/(?:designArtifact|docgen-components|recipeStateDoc)\/(?!package\.json$)/u,
    /^packages\/services\/[^/]+\/(?:.*\/)?(?:tests|__tests__|__fixtures__)\//u,
];
const planned = (path: string): boolean => PLANNED_LIST.some((pattern) => pattern.test(path));

const git = (args: readonly string[]): string =>
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- git is found on PATH; it is the developer's own
    execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

let scratch = '';
let paths: readonly string[] = [];
let before: (path: string) => Kind;

beforeAll(async () => {
    paths = [
        ...new Set(
            git(['log', '--first-parent', '--no-renames', '-m', '--name-only', '--pretty=format:', RANGE])
                .split('\n')
                .filter((path) => path !== ''),
        ),
        // By code unit, as the digest was made.
    ].sort((a, b) => Number(a > b) - Number(a < b));
    // Inside the package, so the old module still resolves `picomatch`.
    scratch = mkdtempSync(join(import.meta.dirname, '..', '.replay-'));

    const old = join(scratch, 'impactPolicy.ts');

    writeFileSync(old, git(['show', `${FROZEN}:packages/tools/e2ePlan/src/impactPolicy.ts`]));

    const module = (await import(pathToFileURL(old).href)) as {
        classifyPath: (path: string) => { readonly kind: Kind } | undefined;
    };

    before = (path) => module.classifyPath(path)?.kind ?? 'graph';
});

afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
});

const after = (path: string, tier: 'web' | 'mobile'): Kind => classifyPath(path, tier)?.kind ?? 'graph';

describe('the replay of the merged paths', () => {
    it('reads the whole set of paths', () => {
        expect({
            count: paths.length,
            sha256: createHash('sha256')
                .update(paths.map((path) => `${path}\n`).join(''))
                .digest('hex'),
        }).toEqual(INPUT);
    });

    it('leaves every web answer as it was', () => {
        expect(paths.filter((path) => after(path, 'web') !== before(path))).toEqual([]);
    });

    // `graph` may narrow where `global` cannot, so only these two moves off the old answer are allowed.
    it('moves a phone answer only to nothing, or from the graph to everything for a declared workflow', () => {
        const moved = paths.filter((path) => {
            const answer = after(path, 'mobile');

            return (
                answer !== before(path) &&
                answer !== 'irrelevant' &&
                !(answer === 'global' && before(path) === 'graph' && DEVICE_WORKFLOWS.includes(path))
            );
        });

        expect(moved).toEqual([]);
    });

    it('narrows only the nothing-list and the workflows that reach no device run', () => {
        const narrowed = paths.filter(
            (path) => after(path, 'mobile') === 'irrelevant' && before(path) !== 'irrelevant',
        );
        const undeclared = (path: string): boolean =>
            path.startsWith('.github/workflows/') && !DEVICE_WORKFLOWS.includes(path);

        expect(narrowed.filter((path) => !planned(path) && !undeclared(path))).toEqual([]);
        // Both rules are exercised: a comparison against the new code itself would narrow nothing.
        expect(narrowed.some((path) => planned(path))).toBe(true);
        expect(narrowed.some(undeclared)).toBe(true);
    });

    it('still selects nothing, or everything, for each listed path the config rules do not claim', () => {
        const listed = paths.filter((path) => planned(path));

        expect(listed.length).toBeGreaterThan(100);
        expect(listed.filter((path) => after(path, 'mobile') === 'graph')).toEqual([]);
    });
});
