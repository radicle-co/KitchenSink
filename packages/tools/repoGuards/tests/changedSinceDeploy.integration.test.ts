/**
 * Integration suite for `changedSinceDeploy.sh evaluate`: what a production run deploys, counted from the last deploy
 * that ended green. `__tests__/changedSinceDeploy.test.ts` covers the pure table.
 *
 * Real: the script, `git` on a small repository, `jq`, the path map and the checkout depth as `prod-deploy.yml` states
 * them, and the text of its `Compute deploy flags` step, whose six values are what every row asserts. Stubbed: `gh`,
 * which answers by URL and hides earlier attempts unless the query says `filter=all`.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { computeFlags, workflow } from '../__tests__/prodDeployFlags.js';
import { throwawayRepoEnv } from '../__tests__/throwawayRepoEnv.js';

const SCRIPT = fileURLToPath(new URL('../../../../.github/scripts/changedSinceDeploy.sh', import.meta.url));

/** By absolute path, so that no lookup on `PATH` decides which git and bash run. */
const GIT = '/usr/bin/git';
const BASH = '/bin/bash';

const GH_STUB = `#!/usr/bin/env bash
dir="$GH_STUB_DIR"
printf '%s\\n' "$*" >> "$dir/argv"
url="$2"
case "$url" in
  */workflows/*/runs\\?*) file="$dir/runs" ;;
  */jobs\\?*filter=all*) id="\${url#*/actions/runs/}"; file="$dir/jobs/\${id%%/*}" ;;
  */jobs*) id="\${url#*/actions/runs/}"; file="$dir/latest/\${id%%/*}" ;;
  *) file="$dir/none" ;;
esac
if [ ! -f "$file" ] || [ "$(cat "$file")" = 'FAIL' ]; then
  echo 'HTTP 502: Bad Gateway' >&2
  exit 1
fi
cat "$file"
`;

/** Fails `git log` for one path, as a broken object store would, and hands everything else to the real git. */
const GIT_STUB = `#!/usr/bin/env bash
if [ "$1" = 'log' ] && [[ "$*" == *"$BROKEN_PATH"* ]]; then
  echo 'fatal: bad object' >&2
  exit 128
fi
exec "$REAL_GIT" "$@"
`;

const GROUPS = ['global', 'service', 'webhooks', 'food', 'recipe', 'search'] as const;
type Group = (typeof GROUPS)[number];
type Flags = Readonly<Record<`deploy_${Group}`, string>>;

/** The six values, `true` for the named legs. Pure. */
const deploys = (...legs: readonly Group[]): Flags =>
    Object.fromEntries(GROUPS.map((group) => [`deploy_${group}`, String(legs.includes(group))])) as Flags;

const EVERYTHING = deploys(...GROUPS);
const NOTHING = deploys();

const GLOBAL_FILE = 'packages/infra/global/stack.ts';
const RECIPE_FILE = 'packages/services/recipe-service/src/a.ts';
const FOOD_FILE = 'packages/services/food-service/src/a.ts';
const SEARCH_FILE = 'packages/services/remote-search/src/a.ts';
// What those files deploy: a `global` change implies identity, and a food deploy deploys search first.
const AFTER_GLOBAL: readonly Group[] = ['global', 'service', 'webhooks'];

const deployJob = workflow().jobs['deploy'];

/** The name of the job whose conclusion counts, as the workflow states it. */
const JOB_NAME = deployJob.name ?? '';

/** The step of the deploy job that has this id or uses this action. */
const deployStep = (predicate: (step: { id?: string; uses?: string }) => boolean) => {
    const step = deployJob.steps?.find(predicate);

    if (step === undefined) {
        throw new Error('prod-deploy.yml no longer has the step this suite reads');
    }

    return step;
};

/** The path map exactly as the workflow hands it to the script. */
const filters = (): string => {
    const value = deployStep((step) => step.id === 'changes').env?.['FILTERS'];

    if (typeof value !== 'string') {
        throw new Error('the `changes` step has no `env.FILTERS`');
    }

    return value;
};

/** How many commits the workflow's checkout fetches: 0 is all of them, and no line means one. */
const fetchDepth = (): number =>
    Number(deployStep((step) => step.uses?.startsWith('actions/checkout@') === true).with?.['fetch-depth'] ?? 1);

let workdir: string;
let binDir: string;

beforeAll(() => {
    workdir = mkdtempSync(join(tmpdir(), 'changed-since-'));
    binDir = join(workdir, 'bin');
    mkdirSync(binDir);
    writeFileSync(join(binDir, 'gh'), GH_STUB);
    chmodSync(join(binDir, 'gh'), 0o755);
});

afterAll(() => {
    rmSync(workdir, { recursive: true, force: true });
});

/** A throwaway origin repository. Every method is a git command on it. */
class History {
    readonly dir = mkdtempSync(join(workdir, 'origin-'));

    constructor() {
        this.git('init', '--quiet', '--initial-branch=main');
        this.git('config', 'user.email', 'changed@test.invalid');
        this.git('config', 'user.name', 'Changed Since Test');
    }

    /** @sideEffect Runs git in the origin repository. */
    git(...args: readonly string[]): string {
        return execFileSync(GIT, [...args], { cwd: this.dir, env: throwawayRepoEnv(), encoding: 'utf8' }).trim();
    }

    /**
     * Write (or with `null` delete) files and commit them.
     *
     * @returns The commit.
     */
    commit(files: Readonly<Record<string, string | null>>): string {
        for (const [file, content] of Object.entries(files)) {
            if (content === null) {
                this.git('rm', '--quiet', file);
                continue;
            }

            mkdirSync(dirname(join(this.dir, file)), { recursive: true });
            writeFileSync(join(this.dir, file), content);
            this.git('add', file);
        }

        this.git('commit', '--quiet', '--allow-empty', '-m', 'change');

        return this.git('rev-parse', 'HEAD');
    }

    /** The checkout a run of `own` has: as many commits as the workflow fetches, over `file://` so depth binds. */
    checkout(own: string): string {
        const clone = join(mkdtempSync(join(workdir, 'clone-')), 'repo');
        const depth = fetchDepth();
        const tag = `run-${own}`;

        this.git('tag', '--force', tag, own);
        const shallow = depth === 0 ? [] : ['--depth', String(depth)];

        execFileSync(GIT, ['clone', '--quiet', ...shallow, '--branch', tag, `file://${this.dir}`, clone], {
            env: throwawayRepoEnv(),
            stdio: 'pipe',
        });

        return clone;
    }
}

interface Job {
    readonly name: string;
    readonly status: string;
    readonly conclusion: string | null;
    readonly steps: readonly { readonly name: string }[];
}

const job = (conclusion: string | null, status = 'completed', steps = 1): Job => ({
    name: JOB_NAME,
    status,
    conclusion,
    steps: Array.from({ length: steps }, () => ({ name: 'Set up job' })),
});

interface Run {
    readonly sha: string;
    readonly conclusion: string | null;
    readonly status?: string;
    /** Every attempt's jobs, or what GitHub answers in their place. */
    readonly jobs: readonly Job[] | 'FAIL' | '';
    /** The latest attempt's jobs, when they differ. */
    readonly latest?: readonly Job[];
}

const green = (sha: string): Run => ({ sha, conclusion: 'success', jobs: [job('success')] });
const failed = (sha: string): Run => ({ sha, conclusion: 'failure', jobs: [job('failure')] });
/** A run that a newer one replaced while it waited: GitHub lists no job for it. */
const replaced = (sha: string): Run => ({ sha, conclusion: 'cancelled', jobs: [] });
/** The run that is asking, as GitHub lists it: its deploy job is going. */
const running = (sha: string): Run => ({
    sha,
    status: 'in_progress',
    conclusion: null,
    jobs: [job(null, 'in_progress')],
});

interface Scenario {
    readonly history: History;
    readonly own: string;
    /** Newest first; `'FAIL'` or any other text is what GitHub answers in place of the list. */
    readonly runs: readonly Run[] | string;
    readonly event?: 'push' | 'workflow_dispatch';
    readonly attempt?: number;
    readonly brokenPath?: string;
    /** A path map in place of the workflow's. */
    readonly map?: string;
}

interface Outcome {
    readonly status: number;
    readonly log: string;
    /** What the run deploys: `null` when the script did not end green, so no later step runs. */
    readonly deploys: Flags | null;
    readonly argv: string;
}

/** The six values of the step's outputs, without the closure's reason line. Pure. */
const legs = (outputs: Record<string, string>): Flags =>
    Object.fromEntries(Object.entries(outputs).filter(([name]) => name.startsWith('deploy_'))) as Flags;

/**
 * Run the script as the workflow's step does, then the real flags step on what it wrote.
 *
 * @sideEffect Clones a repository, writes stub answers and spawns `bash`.
 */
const evaluate = ({ history, own, runs, event = 'push', attempt = 1, brokenPath, map }: Scenario): Outcome => {
    const clone = history.checkout(own);
    const dir = mkdtempSync(join(workdir, 'case-'));
    const outputFile = join(dir, 'output');
    const jobsAnswer = (jobs: Run['jobs']): string =>
        typeof jobs === 'string' ? jobs : JSON.stringify({ total_count: jobs.length, jobs });

    mkdirSync(join(dir, 'jobs'));
    mkdirSync(join(dir, 'latest'));
    writeFileSync(outputFile, '');

    if (typeof runs === 'string') {
        writeFileSync(join(dir, 'runs'), runs);
    } else {
        writeFileSync(
            join(dir, 'runs'),
            JSON.stringify({
                workflow_runs: runs.map((run, index) => ({
                    id: 1000 - index,
                    head_sha: run.sha,
                    status: run.status ?? 'completed',
                    conclusion: run.conclusion,
                })),
            }),
        );
        runs.forEach((run, index) => {
            writeFileSync(join(dir, 'jobs', String(1000 - index)), jobsAnswer(run.jobs));
            writeFileSync(join(dir, 'latest', String(1000 - index)), jobsAnswer(run.latest ?? run.jobs));
        });
    }

    const stubs = [binDir];

    if (brokenPath !== undefined) {
        const gitDir = join(dir, 'gitStub');

        mkdirSync(gitDir);
        writeFileSync(join(gitDir, 'git'), GIT_STUB);
        chmodSync(join(gitDir, 'git'), 0o755);
        stubs.unshift(gitDir);
    }

    const result = spawnSync(BASH, [SCRIPT, 'evaluate'], {
        cwd: clone,
        encoding: 'utf8',
        env: {
            ...throwawayRepoEnv(),
            PATH: `${stubs.join(':')}:${process.env['PATH'] ?? ''}`,
            GH_STUB_DIR: dir,
            REAL_GIT: GIT,
            BROKEN_PATH: brokenPath ?? '',
            GITHUB_REPOSITORY: 'o/r',
            GITHUB_SHA: own,
            GITHUB_EVENT_NAME: event,
            GITHUB_RUN_ATTEMPT: String(attempt),
            GITHUB_OUTPUT: outputFile,
            FILTERS: map ?? filters(),
        },
    });
    const status = result.status ?? -1;
    const written = readFileSync(outputFile, 'utf8')
        .split('\n')
        .filter((line) => line.includes('='))
        .map((line) => line.split('='));

    return {
        status,
        log: `${result.stdout}${result.stderr}`,
        argv: existsSync(join(dir, 'argv')) ? readFileSync(join(dir, 'argv'), 'utf8') : '',
        deploys:
            status === 0
                ? legs(
                      computeFlags({
                          'github.event_name': event,
                          'steps.imports.outputs.unmet_imports': '',
                          'steps.seed.outputs.state': 'current',
                          'steps.remote-search-shared.outputs.state': 'present',
                          ...Object.fromEntries(
                              written.map(([group, value]) => [`steps.changes.outputs.${group}`, value]),
                          ),
                      }),
                  )
                : null,
    };
};

/** A refusal: red, nothing written, and the way on. */
const expectRefused = (outcome: Outcome): void => {
    expect(outcome.status).toBe(1);
    expect(outcome.deploys).toBeNull();
    expect(outcome.log).toContain('::error::');
    expect(outcome.log).toContain('start a run by hand on main');
};

/** Green, with every leg, and the reason in the log. */
const expectEverything = (outcome: Outcome, reason: string): void => {
    expect(outcome.status).toBe(0);
    expect(outcome.deploys).toEqual(EVERYTHING);
    expect(outcome.log).toContain(`deploying everything: `);
    expect(outcome.log).toContain(reason);
};

/** A deployed commit, then one that changes the shared stacks, then one that changes recipe-service. */
const threeMerges = () => {
    const history = new History();
    const deployed = history.commit({ 'README.md': 'start' });
    const stacks = history.commit({ [GLOBAL_FILE]: 'a' });
    const recipe = history.commit({ [RECIPE_FILE]: 'a' });

    return { history, deployed, stacks, recipe };
};

describe('changedSinceDeploy evaluate: what is counted', () => {
    it('is tested against a checkout of the depth the workflow states', () => {
        const history = new History();

        history.commit({ a: '1' });
        const own = history.commit({ a: '2' });
        const clone = join(mkdtempSync(join(workdir, 'shallow-')), 'repo');

        execFileSync(GIT, ['clone', '--quiet', '--depth', '1', `file://${history.dir}`, clone], {
            env: throwawayRepoEnv(),
            stdio: 'pipe',
        });

        // Without this, a plain folder clone would ignore the depth and every row below would see all of history.
        expect(
            execFileSync(GIT, ['rev-list', '--count', own], { cwd: clone, env: throwawayRepoEnv() }).toString(),
        ).toBe('1\n');
    });

    it('deploys what two replaced runs left behind (AE1, AE5)', () => {
        const { history, deployed, stacks, recipe } = threeMerges();
        const own = history.commit({ 'docs/x.md': 'x' });
        const outcome = evaluate({
            history,
            own,
            runs: [running(own), replaced(recipe), replaced(stacks), green(deployed)],
        });

        expect(outcome.deploys).toEqual(deploys(...AFTER_GLOBAL, 'recipe'));
        expect(outcome.log).toContain(`counting from ${deployed}`);
        expect(outcome.argv).toContain('repos/o/r/actions/workflows/prod-deploy.yml/runs?branch=main&');
    });

    it('deploys what a failed run left behind (AE2)', () => {
        const { history, deployed, stacks, recipe } = threeMerges();

        expect(evaluate({ history, own: recipe, runs: [failed(stacks), green(deployed)] }).deploys).toEqual(
            deploys(...AFTER_GLOBAL, 'recipe'),
        );
    });

    it('deploys a part whose change was taken back after a failed run (AE2)', () => {
        const history = new History();
        const deployed = history.commit({ [GLOBAL_FILE]: 'old' });
        const changed = history.commit({ [GLOBAL_FILE]: 'new' });
        const own = history.commit({ [GLOBAL_FILE]: 'old' });

        expect(evaluate({ history, own, runs: [failed(changed), green(deployed)] }).deploys).toEqual(
            deploys(...AFTER_GLOBAL),
        );
    });

    it('deploys only what changed since a green run (AE3)', () => {
        const { history, stacks, recipe } = threeMerges();

        expect(evaluate({ history, own: recipe, runs: [green(stacks)] }).deploys).toEqual(deploys('recipe'));
    });

    it('counts from a deploy that ended green although its web check failed (AE6a)', () => {
        const history = new History();
        const deployed = history.commit({ [GLOBAL_FILE]: 'a' });
        const own = history.commit({ [FOOD_FILE]: 'a' });
        // The jobs of run 53158690366, cut down, with its two conclusions exchanged: deploy green, web check red.
        const record: Run = {
            sha: deployed,
            conclusion: 'failure',
            jobs: [job('success'), { ...job('failure'), name: 'Verify Production Web Surface' }],
        };

        expect(evaluate({ history, own, runs: [record] }).deploys).toEqual(deploys('food', 'search'));
    });

    it('counts a green deploy of an earlier attempt', () => {
        const { history, stacks, recipe } = threeMerges();
        const outcome = evaluate({
            history,
            own: recipe,
            runs: [{ sha: stacks, conclusion: 'failure', jobs: [job('success'), job('failure')], latest: [] }],
        });

        expect(outcome.deploys).toEqual(deploys('recipe'));
    });

    it('counts a merge commit with its own change, and not what its branch forked from', () => {
        const history = new History();

        history.commit({ [SEARCH_FILE]: '1' });
        history.git('checkout', '--quiet', '-b', 'side');
        history.commit({ 'docs/side.md': 'x' });
        history.git('checkout', '--quiet', 'main');
        const deployed = history.commit({ [SEARCH_FILE]: '2' });

        // The merge keeps the branch's old search file, which the branch itself never touched: only a look at the
        // first parent sees that.
        history.git('merge', '--quiet', '--no-commit', '--no-ff', 'side');
        history.git('checkout', 'side', '--', SEARCH_FILE);
        const own = history.commit({ [RECIPE_FILE]: 'in the merge itself' });

        expect(evaluate({ history, own, runs: [green(deployed)] }).deploys).toEqual(deploys('recipe', 'search'));
    });

    it('counts a file that was moved out of a part, and a deleted one, for the part they left (AE5a)', () => {
        const history = new History();
        const deployed = history.commit({ [RECIPE_FILE]: 'moved content', [FOOD_FILE]: 'deleted content' });

        history.git('mv', RECIPE_FILE, 'README.md');
        const own = history.commit({ [FOOD_FILE]: null });

        expect(evaluate({ history, own, runs: [green(deployed)] }).deploys).toEqual(
            deploys('food', 'recipe', 'search'),
        );
    });

    it('deploys nothing when the green run is started again, and says so (AE6b)', () => {
        const { history, recipe } = threeMerges();
        // Its first attempt ended green and this one is going: both stand in the one run's jobs.
        const again: Run = {
            sha: recipe,
            status: 'in_progress',
            conclusion: null,
            jobs: [job('success'), job(null, 'in_progress')],
        };
        const outcome = evaluate({ history, own: recipe, attempt: 2, runs: [again] });

        expect(outcome.status).toBe(0);
        expect(outcome.deploys).toEqual(NOTHING);
        expect(outcome.log).toContain(`nothing since ${recipe}`);
        expect(outcome.log).toContain('start a run by hand on main');
    });

    it('deploys the range when the newest run failed halfway and is started again (P11)', () => {
        const { history, stacks, recipe } = threeMerges();

        expect(evaluate({ history, own: recipe, attempt: 2, runs: [failed(recipe), green(stacks)] }).deploys).toEqual(
            deploys('recipe'),
        );
    });
});

describe('changedSinceDeploy evaluate: an old run is refused', () => {
    it.each(['push', 'workflow_dispatch'] as const)('a repeated %s run, older than a green deploy (AE6)', (event) => {
        const { history, stacks, recipe } = threeMerges();

        expectRefused(evaluate({ history, own: stacks, event, attempt: 2, runs: [green(recipe), failed(stacks)] }));
    });

    it('a run older than a newer one that failed halfway, the last green one being older still', () => {
        const { history, deployed, stacks, recipe } = threeMerges();

        expectRefused(
            evaluate({
                history,
                own: stacks,
                attempt: 2,
                runs: [failed(recipe), replaced(stacks), green(deployed)],
            }),
        );
    });

    it('a green run that is repeated after a newer one failed halfway', () => {
        const { history, stacks, recipe } = threeMerges();

        expectRefused(evaluate({ history, own: stacks, attempt: 2, runs: [failed(recipe), green(stacks)] }));
    });

    it('a run older than one whose deploy job is still going', () => {
        const { history, deployed, stacks, recipe } = threeMerges();

        expectRefused(evaluate({ history, own: stacks, attempt: 2, runs: [running(recipe), green(deployed)] }));
    });

    it.each(['failure', 'timed_out'])('a run older than one whose deploy job ended %s with no step listed', (end) => {
        const { history, deployed, stacks, recipe } = threeMerges();
        const newer: Run = { sha: recipe, conclusion: end, jobs: [job(end, 'completed', 0)] };

        expectRefused(evaluate({ history, own: stacks, attempt: 2, runs: [newer, green(deployed)] }));
    });

    it('a run older than one whose deploy job was cancelled after it had begun', () => {
        const { history, deployed, stacks, recipe } = threeMerges();
        const newer: Run = { sha: recipe, conclusion: 'cancelled', jobs: [job('cancelled')] };

        expectRefused(evaluate({ history, own: stacks, attempt: 2, runs: [newer, green(deployed)] }));
    });

    it('a repeated run when a newer deploy started on a commit the checkout does not have', () => {
        const { history, deployed, recipe } = threeMerges();

        expectRefused(evaluate({ history, own: recipe, attempt: 2, runs: [failed('0'.repeat(40)), green(deployed)] }));
    });

    it('does not refuse for a newer run whose deploy job was cancelled before it ran', () => {
        const { history, deployed, stacks, recipe } = threeMerges();
        const newer: Run = { sha: recipe, conclusion: 'cancelled', jobs: [job('cancelled', 'completed', 0)] };

        expect(evaluate({ history, own: stacks, attempt: 2, runs: [newer, green(deployed)] }).deploys).toEqual(
            deploys(...AFTER_GLOBAL),
        );
    });

    it('a first push run that is older than the green deploy', () => {
        const { history, stacks, recipe } = threeMerges();

        expectRefused(evaluate({ history, own: stacks, runs: [green(recipe)] }));
    });
});

describe('changedSinceDeploy evaluate: when the count cannot be told', () => {
    const noGreenRun = (sha: string): Run[] => [replaced(sha)];

    it('deploys everything when no run has a green deploy (AE4)', () => {
        const { history, stacks, recipe } = threeMerges();

        expectEverything(evaluate({ history, own: recipe, runs: noGreenRun(stacks) }), 'no run among the newest 50');
    });

    it.each([
        ['does not answer', 'FAIL', 'did not answer with the runs'],
        ['answers with no JSON', 'not json', 'was not a list of runs'],
        ['answers with nothing', '', 'was not a list of runs'],
    ])('deploys everything when GitHub %s (AE4)', (_what, answer, reason) => {
        const { history, recipe } = threeMerges();

        expectEverything(evaluate({ history, own: recipe, runs: answer }), reason);
    });

    it('deploys everything when main does not lead from the deployed commit to this one (AE4)', () => {
        const { history, deployed, recipe } = threeMerges();

        history.git('checkout', '--quiet', '-b', 'elsewhere', deployed);
        const elsewhere = history.commit({ 'docs/y.md': 'y' });

        expectEverything(evaluate({ history, own: recipe, runs: [green(elsewhere)] }), 'does not lead from');
    });

    it('refuses a repeated run when GitHub does not answer (AE6c)', () => {
        const { history, recipe } = threeMerges();

        const outcome = evaluate({ history, own: recipe, attempt: 2, runs: 'FAIL' });

        expectRefused(outcome);
        // The way on is said outright: this run may have replaced nothing.
        expect(outcome.log).toContain('nothing is deployed; start a run by hand on main');
    });

    it.each([
        ['the call fails', 'FAIL' as const, 'did not answer with the jobs'],
        ['the answer is empty', '' as const, 'was not a list of jobs'],
        ['the green run lists no job', [] as const, 'lists no job'],
    ])('does not pass over the newest run when %s (P3, O2)', (_what, jobs, reason) => {
        const { history, stacks, recipe } = threeMerges();
        const newest: Run = { sha: recipe, conclusion: 'success', jobs };
        const runs = [newest, green(stacks)];

        expectRefused(evaluate({ history, own: stacks, attempt: 2, runs }));
        expectEverything(evaluate({ history, own: recipe, runs }), reason);
    });

    it('counts past a newer run that still waits and lists no job', () => {
        const { history, stacks, recipe } = threeMerges();
        const pending: Run = { sha: recipe, status: 'pending', conclusion: null, jobs: [] };

        expect(evaluate({ history, own: recipe, runs: [pending, green(stacks)] }).deploys).toEqual(deploys('recipe'));
    });

    it.each([
        ['an empty group', '{"recipe": []}'],
        ['an empty path', '{"recipe": [""]}'],
        ['a path that is no text', '{"recipe": [1]}'],
    ])('decides nothing on a map with %s, which would match every file or none', (_what, map) => {
        const { history, stacks, recipe } = threeMerges();
        const outcome = evaluate({ history, own: recipe, runs: [green(stacks)], map });

        expect(outcome.status).toBe(2);
        expect(outcome.log).toContain('FILTERS');
        expect(outcome.argv).toBe('');
    });

    it('deploys everything, asking nobody, on a first start by hand (O4)', () => {
        const { history, recipe } = threeMerges();
        const outcome = evaluate({ history, own: recipe, event: 'workflow_dispatch', runs: 'FAIL' });

        expectEverything(outcome, 'started by hand');
        expect(outcome.argv).toBe('');
    });

    it('deploys everything when git cannot list one group, and refuses a repeated run (P2)', () => {
        const { history, stacks, recipe } = threeMerges();
        const scenario = { history, own: recipe, runs: [green(stacks)], brokenPath: 'food-service' };

        expectEverything(evaluate(scenario), "git could not list the changes of 'food'");
        expectRefused(evaluate({ ...scenario, attempt: 2 }));
    });
});
