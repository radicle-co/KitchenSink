/**
 * The real `bin/maestroLanes.ts` with `gh`, `git`, `ssh` and the environment reads replaced by scripts on `PATH`, so a
 * test reaches the door's own wiring without a device, a network or AWS.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const TREE = 'c'.repeat(40);
const dirs: string[] = [];

/** @sideEffect Removes every temporary folder a run made. */
export function removeDoorRuns(): void {
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
}

/** The `gh pr view` answer of a ready pull request, with `over` laid on it. */
const pullJson = (over: Readonly<Record<string, unknown>>): string =>
    JSON.stringify({
        number: 692,
        state: 'OPEN',
        isDraft: false,
        headRefOid: HEAD,
        baseRefOid: BASE,
        statusCheckRollup: [
            { name: 'ci / CI verdict', status: 'COMPLETED', conclusion: 'SUCCESS', startedAt: '2026-12-14T10:00:00Z' },
        ],
        ...over,
    });

/** The impact selector's answer when no change touches a screen a flow covers. */
const EMPTY_PLAN = JSON.stringify({
    web: { kind: 'some', ids: [] },
    mobile: { kind: 'some', ids: [] },
    warnings: [],
    skipped: ['notes/a.md'],
    base: { kind: 'none', reason: 'no green run is recorded' },
    treeAtStart: TREE,
    previous: null,
});

export interface DoorOptions {
    /** What `git rev-parse HEAD` answers after its first call, to move HEAD under a run. */
    readonly laterHead?: string;
    readonly env?: Readonly<Record<string, string>>;
    /** Fields laid over the ready pull request, or `none` when the branch has no pull request. */
    readonly pr?: 'none' | Readonly<Record<string, unknown>>;
    /** Fields laid over the selector's plan. */
    readonly plan?: Readonly<Record<string, unknown>>;
    /** The selector exits with a failure. */
    readonly plannerFails?: boolean;
    /** The sources the app's exported bundle lists; unset, `expo export` fails. */
    readonly bundled?: readonly string[];
    /** The selector sends the door a SIGTERM and then stays busy, as a slow planner does when the run is stopped. */
    readonly stoppedWhilePlanning?: boolean;
}

/**
 * Runs the door over a pull request (a ready one unless `pr` says otherwise). Every stub fails on a call it does not
 * expect.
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
        gh:
            options.pr === 'none'
                ? '#!/bin/bash\necho "no pull requests found for branch" >&2\nexit 1\n'
                : `#!/bin/bash\ncat <<'JSON'\n${pullJson(options.pr ?? {})}\nJSON\n`,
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
            `  "merge-base ${BASE} "*) echo ${BASE} ;;`,
            // The one flow file the branch changed, which the draft waiver asks for.
            '  "diff --name-only"*) echo packages/apps/commise/mobile/.maestro/recipes/a.yaml ;;',
            '  *) ;;',
            'esac',
            'exit 0',
            '',
        ].join('\n'),
        bash: [
            '#!/bin/bash',
            // The flow ids a named flow is checked against, read from the real registry.
            'case "$1 $2" in *"runMaestroFlows.sh plan") exec /bin/bash "$@" ;; esac',
            // The bundle export of the source rule, whose last argument is the output folder.
            ...(options.bundled === undefined
                ? []
                : [
                      `case "$2" in export-bundle) echo '${JSON.stringify({ sources: options.bundled })}' > "\${@: -1}/app.js.map"; exit 0 ;; esac`,
                  ]),
            'case "$2" in',
            '  *local_maestro_seed_env*) exec /usr/bin/env -0 ;;',
            '  *local_maestro_settings*) exec /bin/bash "$@" ;;',
            '  *) echo "unexpected bash call: $*" >&2; exit 97 ;;',
            'esac',
            '',
        ].join('\n'),
        npx: [
            '#!/bin/bash',
            `echo "$*" >> ${root}/npx.log`,
            ...(options.stoppedWhilePlanning === true
                ? [
                      `echo $$ > ${root}/planner.pid`,
                      'kill -TERM "$PPID"',
                      'read -r -t 20 <> <(:)',
                      `touch ${root}/planner.finished`,
                      'exit 0',
                  ]
                : []),
            ...(options.plannerFails === true ? ['exit 1'] : []),
            'case "$*" in',
            `  "tsx "*"/e2ePlan/bin/plan.ts --json --repo "*" --platform android"|"tsx "*"/e2ePlan/bin/plan.ts --json --repo "*" --platform ios") echo '${JSON.stringify({ ...JSON.parse(EMPTY_PLAN), ...options.plan })}' ;;`,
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
        passRecordFolderMade: existsSync(path.join(state, 'kitchensink', 'e2eGreen')),
        stateFolderMade: existsSync(path.join(state, 'kitchensink', 'localMaestro')),
        /** Each `npx` command line the door ran, which is how it asks the selector. */
        plannerCalls: (): string[] => readFileSync(path.join(root, 'npx.log'), 'utf8').trim().split('\n'),
        /** The process id of the selector that `stoppedWhilePlanning` left busy. */
        plannerPid: (): number => Number(readFileSync(path.join(root, 'planner.pid'), 'utf8')),
        /** Whether that selector was left to end by itself. */
        plannerFinished: (): boolean => existsSync(path.join(root, 'planner.finished')),
        ledgerFiles: (): string[] =>
            readdirSync(ledgerRoot, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.jsonl')),
    };
}
