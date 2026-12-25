/**
 * The real `bin/maestroLanes.ts` with `gh`, `git`, `ssh` and the environment reads replaced by scripts on `PATH`, so a
 * test reaches the door's own wiring without a device, a network or AWS.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const TREE = 'c'.repeat(40);
const dirs: string[] = [];

/** @sideEffect Removes every temporary folder a run made. */
export function removeDoorRuns(): void {
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
}

const PULL = JSON.stringify({
    number: 692,
    state: 'OPEN',
    isDraft: false,
    headRefOid: HEAD,
    baseRefOid: BASE,
    statusCheckRollup: [
        { name: 'ci / CI verdict', status: 'COMPLETED', conclusion: 'SUCCESS', startedAt: '2026-12-14T10:00:00Z' },
    ],
});

/** The impact selector's answer when no change touches a screen a flow covers. */
const EMPTY_PLAN = JSON.stringify({
    web: { kind: 'some', ids: [] },
    mobile: { kind: 'some', ids: [] },
    warnings: [],
    base: { kind: 'none', reason: 'no green run is recorded' },
    treeAtStart: TREE,
    previous: null,
});

export interface DoorOptions {
    /** What `git rev-parse HEAD` answers after its first call, to move HEAD under a run. */
    readonly laterHead?: string;
    readonly env?: Readonly<Record<string, string>>;
}

/**
 * Runs the door over a ready pull request. Every stub fails on a call it does not expect.
 *
 * @sideEffect Spawns the door and writes under the OS temp directory.
 */
export function runDoor(argv: readonly string[], options: DoorOptions = {}) {
    const root = mkdtempSync(path.join(tmpdir(), 'maestroDoor-'));
    const bin = path.join(root, 'bin');
    const state = path.join(root, 'state');

    dirs.push(root);
    mkdirSync(bin);

    const scripts: Readonly<Record<string, string>> = {
        gh: `#!/bin/bash\ncat <<'JSON'\n${PULL}\nJSON\n`,
        git: [
            '#!/bin/bash',
            'case "$*" in',
            `  "rev-parse HEAD") if [ -e ${root}/headRead ]; then echo ${options.laterHead ?? HEAD}; else`,
            `    touch ${root}/headRead; echo ${HEAD}; fi ;;`,
            '  "status --porcelain") ;;',
            '  "symbolic-ref --quiet HEAD") echo refs/heads/branch ;;',
            '  "symbolic-ref --quiet --short HEAD") echo branch ;;',
            `  "rev-parse --path-format=absolute --git-path index") echo ${root}/index ;;`,
            `  "rev-parse --path-format=absolute --git-common-dir") echo ${root}/common ;;`,
            `  "write-tree") echo ${TREE} ;;`,
            `  "merge-base ${BASE} HEAD") echo ${BASE} ;;`,
            '  *) ;;',
            'esac',
            'exit 0',
            '',
        ].join('\n'),
        bash: [
            '#!/bin/bash',
            // The flow ids a named flow is checked against, read from the real registry.
            'case "$1 $2" in *"runMaestroFlows.sh plan") exec /bin/bash "$@" ;; esac',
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
        // The Mac never answers.
        ssh: '#!/bin/bash\nexit 255\n',
        scp: '#!/bin/bash\nexit 255\n',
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
            LOCAL_MAESTRO_IOS_HOST: 'mac',
            LOCAL_MAESTRO_ANDROID_ON: 'wsl',
            ...options.env,
        },
        encoding: 'utf8',
        timeout: 60_000,
    });
    const ledgerRoot = path.join(state, 'kitchensink', 'e2eLedger');

    return {
        status: result.status,
        stdout: result.stdout,
        stderr: result.stderr,
        ledgerFiles: (): string[] =>
            readdirSync(ledgerRoot, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.jsonl')),
    };
}
