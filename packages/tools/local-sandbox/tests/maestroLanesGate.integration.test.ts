/**
 * The door's gate wiring, through the real `bin/maestroLanes.ts` with `gh` and `git` replaced by scripts on `PATH`. The
 * gate runs first and fails closed: a refusal exits 2 before the state folder exists, and the `ready-gate` subcommand
 * carries the draft waiver for one named flow whose own file the branch changed.
 *
 * Nothing here touches a device, a network or AWS: the stubs answer every `gh` and `git` call, and no run starts.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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

/**
 * Runs `maestroLanes.ts <argv>` with stub `gh` and `git`.
 *
 * @sideEffect Spawns `tsx` and writes under the OS temp directory.
 */
function door(argv: readonly string[], pr: Pr, env: Readonly<Record<string, string>> = {}) {
    const root = mkdtempSync(path.join(tmpdir(), 'maestroLanesGate-'));
    const bin = path.join(root, 'bin');
    const state = path.join(root, 'state');

    dirs.push(root);
    mkdirSync(bin);
    writeFileSync(
        path.join(bin, 'gh'),
        'none' in pr
            ? '#!/usr/bin/env bash\necho "no pull requests found for branch" >&2\nexit 1\n'
            : `#!/usr/bin/env bash\ncat <<'JSON'\n${pr.json}\nJSON\n`,
    );
    writeFileSync(
        path.join(bin, 'git'),
        [
            '#!/usr/bin/env bash',
            'case "$*" in',
            `  "rev-parse HEAD") echo ${HEAD} ;;`,
            '  "status --porcelain") ;;',
            '  "symbolic-ref --quiet HEAD") echo refs/heads/branch ;;',
            `  "merge-base ${BASE} HEAD") echo ${BASE} ;;`,
            '  "diff --name-only"*) echo packages/apps/commise/mobile/.maestro/recipes/a.yaml ;;',
            '  *) ;;',
            'esac',
            'exit 0',
            '',
        ].join('\n'),
    );
    chmodSync(path.join(bin, 'gh'), 0o755);
    chmodSync(path.join(bin, 'git'), 0o755);

    const result = spawnSync(process.execPath, ['--import', 'tsx', 'bin/maestroLanes.ts', ...argv], {
        cwd: PACKAGE_ROOT,
        env: {
            ...process.env,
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
        stderr: result.stderr,
        stateFolderMade: existsSync(path.join(state, 'kitchensink', 'localMaestro')),
    };
}

const pull = (over: Record<string, unknown>): Pr => ({
    json: JSON.stringify({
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

describe('bin/maestroLanes.ts: a device class', () => {
    it('refuses a sized Android class on the WSL host: exit 2 and the reason on stderr', () => {
        const run = door(
            ['--platform', 'android', '--android-device', 'phone-320x568', '--flows', 'recipes/decimalInput'],
            pull({}),
            { LOCAL_MAESTRO_ANDROID_ON: 'wsl' },
        );

        expect(run.stderr).toMatch(/phone-320x568 runs on the Mac/u);
        expect(run.status).toBe(2);
    });

    it('does not fail the ready-gate subcommand for a device class left in the environment', () => {
        const run = door(['ready-gate', '--flows', 'recipes/a'], pull({}), {
            E2E_IOS_DEVICE: 'iphone-se',
            E2E_ANDROID_DEVICE: 'phone-320x568',
        });

        expect(run.stderr).not.toMatch(/maestro:lanes:/u);
        expect(run.status).toBe(0);
    });
});
