/**
 * The door's gate wiring, through the real `bin/maestroLanes.ts` with `gh` and `git` replaced by scripts on `PATH`. The
 * gate runs first and fails closed: a refusal exits 2 before the state folder exists, and the `ready-gate` subcommand
 * carries the draft waiver for one named flow whose own file the branch changed. A run whose selection is empty goes on
 * to the end of the door, so the pass record it writes (or, for a diagnosis run, does not write) is observed there.
 *
 * Nothing here touches a device, a network or AWS: stubs answer the `gh`, `git`, `npx` and environment calls, and no
 * lane starts.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url));
const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const dirs: string[] = [];

afterEach(() => {
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

/** What the fake `gh pr view` answers: a pull request, or the cause no PR exists. */
type Pr = { readonly json: string } | { readonly none: true };

const TREE = 'c'.repeat(40);

/** The impact selector's answer when no change touches a screen a flow covers. */
const EMPTY_PLAN = JSON.stringify({
    web: { kind: 'some', ids: [] },
    mobile: { kind: 'some', ids: [] },
    warnings: [],
    base: { kind: 'none', reason: 'no green run is recorded' },
    treeAtStart: TREE,
    previous: null,
});

/**
 * The stubs that let the door run past the gate. `bash` answers the environment read, which would otherwise ask AWS for
 * the Clerk secret, and hands the settings read to the real shell; `npx` is the impact selector. Each fails on any
 * other call, so a run that reached the runner or a lane fails instead of reading as "no flows".
 */
const PAST_GATE_STUBS: Readonly<Record<string, string>> = {
    bash: [
        '#!/bin/bash',
        'case "$2" in',
        '  *local_maestro_seed_env*) exec /usr/bin/env -0 ;;',
        '  *local_maestro_settings*) exec /bin/bash "$@" ;;',
        '  *) echo "unexpected bash call: $*" >&2; exit 97 ;;',
        'esac',
        '',
    ].join('\n'),
    npx: [
        '#!/bin/bash',
        'case "$*" in',
        `  "tsx "*"/e2ePlan/bin/plan.ts --json --repo "*" --platform android") echo '${EMPTY_PLAN}' ;;`,
        '  *) echo "unexpected npx call: $*" >&2; exit 97 ;;',
        'esac',
        '',
    ].join('\n'),
};

/**
 * Runs `maestroLanes.ts <argv>` with stub `gh` and `git`, and any `stubs` beside them.
 *
 * @sideEffect Spawns `tsx` and writes under the OS temp directory.
 */
function door(
    argv: readonly string[],
    pr: Pr,
    env: Readonly<Record<string, string>> = {},
    stubs: Readonly<Record<string, string>> = {},
) {
    const root = mkdtempSync(path.join(tmpdir(), 'maestroLanesGate-'));
    const bin = path.join(root, 'bin');
    const state = path.join(root, 'state');

    dirs.push(root);
    mkdirSync(bin);
    const scripts = {
        gh:
            'none' in pr
                ? '#!/bin/bash\necho "no pull requests found for branch" >&2\nexit 1\n'
                : `#!/bin/bash\ncat <<'JSON'\n${pr.json}\nJSON\n`,
        git: [
            '#!/bin/bash',
            'case "$*" in',
            `  "rev-parse HEAD") echo ${HEAD} ;;`,
            '  "status --porcelain") ;;',
            '  "symbolic-ref --quiet HEAD") echo refs/heads/branch ;;',
            '  "symbolic-ref --quiet --short HEAD") echo branch ;;',
            `  "rev-parse --path-format=absolute --git-path index") echo ${path.join(root, 'index')} ;;`,
            `  "rev-parse --path-format=absolute --git-common-dir") echo ${path.join(root, 'common')} ;;`,
            `  "write-tree") echo ${TREE} ;;`,
            `  "merge-base ${BASE} HEAD") echo ${BASE} ;;`,
            '  "diff --name-only"*) echo packages/apps/commise/mobile/.maestro/recipes/a.yaml ;;',
            '  *) ;;',
            'esac',
            'exit 0',
            '',
        ].join('\n'),
        ...stubs,
    };

    for (const [name, script] of Object.entries(scripts)) {
        writeFileSync(path.join(bin, name), script, { mode: 0o755 });
    }

    // A diagnosis variable exported by the caller would turn every run here into a diagnosis run.
    const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'MAESTRO_DIAGNOSIS'));
    const result = spawnSync(process.execPath, ['--import', 'tsx', 'bin/maestroLanes.ts', ...argv], {
        cwd: PACKAGE_ROOT,
        env: {
            ...inherited,
            PATH: `${bin}:${process.env['PATH'] ?? ''}`,
            XDG_STATE_HOME: state,
            GITHUB_ACTIONS: '',
            TURBO_SCM_BASE: '',
            ...env,
        },
        encoding: 'utf8',
        timeout: 60_000,
    });

    return {
        status: result.status,
        stdout: result.stdout,
        stderr: result.stderr,
        passRecordFolderMade: existsSync(path.join(state, 'kitchensink', 'e2eGreen')),
        stateFolderMade: existsSync(path.join(state, 'kitchensink', 'localMaestro')),
    };
}

const pull = (over: Record<string, unknown>): Pr => ({
    json: JSON.stringify({
        number: 692,
        state: 'OPEN',
        isDraft: false,
        headRefOid: HEAD,
        baseRefOid: BASE,
        statusCheckRollup: [
            { name: 'ci / CI verdict', status: 'COMPLETED', conclusion: 'SUCCESS', startedAt: '2026-12-14T10:00:00Z' },
        ],
        ...over,
    }),
});

describe('bin/maestroLanes.ts: the ready gate comes first and fails closed', () => {
    it('refuses a branch with no pull request: exit 2, the named cause on stderr, and no state folder made', () => {
        const run = door(['--platform', 'android'], { none: true });

        expect(run.status).toBe(2);
        expect(run.stderr).toMatch(/refused \(noPullRequest\)/u);
        expect(run.stateFolderMade).toBe(false);
    });

    it('prints each refusal of a draft whose CI has not passed, with its next step', () => {
        const run = door(['--platform', 'android'], pull({ isDraft: true }));

        expect(run.status).toBe(2);
        expect(run.stderr).toMatch(/refused \(draftPullRequest\).*Next: /u);
    });

    it('lets the ready-gate subcommand pass one named flow whose own file the draft changed, with CI failing', () => {
        const failing = pull({
            isDraft: true,
            statusCheckRollup: [
                {
                    name: 'ci / CI verdict',
                    status: 'COMPLETED',
                    conclusion: 'FAILURE',
                    startedAt: '2026-12-14T10:00:00Z',
                },
            ],
        });
        const run = door(['ready-gate', '--flows', 'recipes/a'], failing);

        expect(run.status).toBe(0);
        expect(run.stderr).not.toMatch(/refused/u);
    });

    it('refuses the same draft when the flow it names was not changed', () => {
        const run = door(['ready-gate', '--flows', 'recipes/other'], pull({ isDraft: true }));

        expect(run.status).toBe(2);
        expect(run.stderr).toMatch(/refused \(draftPullRequest\)/u);
    });
});

/**
 * S18. A diagnosis run is for finding a cause, so it writes no pass record whatever it earned. The ready run is the
 * control: the same door, the same empty selection, and it does write one, so a diagnosis run that stopped early could
 * not pass for a diagnosis run that was refused its record.
 */
describe('bin/maestroLanes.ts: only a ready run writes a pass record', () => {
    const throughTheDoor = (env: Readonly<Record<string, string>>) =>
        door(['--platform', 'android'], pull({}), { LOCAL_MAESTRO_ANDROID_ON: 'wsl', ...env }, PAST_GATE_STUBS);

    it('writes the pass record for a ready run', () => {
        const run = throughTheDoor({});

        expect(run.stderr).toBe('');
        expect(run.status).toBe(0);
        expect(run.stdout).toMatch(/android green stamp moved to this run/u);
        expect(run.passRecordFolderMade).toBe(true);
    });

    it('writes none for a diagnosis run that reaches the same end', () => {
        const run = throughTheDoor({ MAESTRO_DIAGNOSIS: 'finding a cause' });

        expect(run.status).toBe(0);
        expect(run.stdout).toMatch(/nothing to run on android/u);
        expect(run.stdout).not.toMatch(/green stamp moved/u);
        expect(run.passRecordFolderMade).toBe(false);
    });
});
