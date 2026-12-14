/**
 * Collects the facts the ready gate decides on (`readyGate.ts`): what GitHub says about the branch's PR and its final CI
 * check, what git says about the head and the working copy, and whether the base commit was fetched.
 *
 * Every answer becomes a fact. What cannot be read becomes an `error`, `unread` or `failed` fact, never a ready one, so a
 * failing tool can only refuse a run. The adapter reports what it read and decides nothing: the draft waiver is the gate's. A diagnosis run asks GitHub nothing: it needs the fetched origin/main and the ancestry.
 *
 * @pattern Adapter — `gh` and `git` behind one `exec` port, read into the plain facts of `readyGate.ts`
 * @sideEffect Runs `gh` and `git`, and fetches from origin.
 */
import { z } from 'zod';

import type { GitFact, PrFact, ReadyFacts } from './readyGate.js';

export interface ExecResult {
    readonly code: number;
    readonly stdout: string;
    readonly stderr: string;
}

export interface ReadyFactsInput {
    exec(command: string, args: readonly string[]): Promise<ExecResult>;
    readonly env: Readonly<Record<string, string | undefined>>;
    /** The flows named on the command line, or undefined for the selected tier. */
    readonly flows: readonly string[] | undefined;
    /** The repository path of a flow's own file. */
    flowFileOf(flow: string): string;
}

/** The name of the check run that is the pull request's CI verdict. */
const CI_VERDICT_CHECK = 'ci / CI verdict';

const PrJson = z.object({
    state: z.enum(['OPEN', 'CLOSED', 'MERGED']),
    isDraft: z.boolean(),
    headRefOid: z.string().min(1),
    baseRefOid: z.string().min(1),
    statusCheckRollup: z
        .array(
            z.object({ name: z.string().optional(), status: z.string().optional(), conclusion: z.string().nullish() }),
        )
        .default([]),
});

type PrJson = z.infer<typeof PrJson>;

type Ci = Extract<PrFact, { kind: 'found' }>['ci'];

/**
 * The CI verdict at the head. A head can carry more than one `ci / CI verdict` run (the manual full suite calls the same
 * workflow), so every one must have completed with success: a failure beats a pending run, and a pending run beats a pass.
 */
function ciOf(pr: PrJson): Ci {
    const checks = pr.statusCheckRollup.filter((entry) => entry.name === CI_VERDICT_CHECK);
    const finished = (check: (typeof checks)[number]): boolean =>
        check.status === undefined || check.status === 'COMPLETED' || (check.conclusion ?? '') !== '';

    if (checks.length === 0) {
        return 'missing';
    }

    if (checks.some((check) => finished(check) && check.conclusion !== 'SUCCESS')) {
        return 'failure';
    }

    return checks.every(finished) ? 'success' : 'pending';
}

type PrRead = { readonly json: PrJson } | { readonly absent: PrFact };

async function readPr(input: ReadyFactsInput): Promise<PrRead> {
    const result = await input.exec('gh', [
        'pr',
        'view',
        '--json',
        'state,isDraft,headRefOid,baseRefOid,statusCheckRollup',
    ]);

    if (result.code !== 0) {
        return /no pull requests? found|no remote for/iu.test(result.stderr)
            ? { absent: { kind: 'none' } }
            : {
                  absent: {
                      kind: 'error',
                      detail: result.stderr.trim().slice(0, 200) || `gh exited ${String(result.code)}`,
                  },
              };
    }

    let raw: unknown;

    try {
        raw = JSON.parse(result.stdout);
    } catch {
        return { absent: { kind: 'error', detail: 'gh printed something that is not JSON' } };
    }

    const parsed = PrJson.safeParse(raw);

    return parsed.success
        ? { json: parsed.data }
        : { absent: { kind: 'error', detail: 'gh printed a PR this door does not understand' } };
}

/** The files the branch changes against its merge base with the PR's base commit, or `unread`. */
async function changedFilesOf(input: ReadyFactsInput, baseRefOid: string): Promise<readonly string[] | 'unread'> {
    const base = await input.exec('git', ['merge-base', baseRefOid, 'HEAD']);

    if (base.code !== 0) {
        return 'unread';
    }

    const diff = await input.exec('git', ['diff', '--name-only', base.stdout.trim(), 'HEAD']);

    return diff.code === 0 ? diff.stdout.split('\n') : 'unread';
}

const failureOf = (result: ExecResult): string =>
    result.stderr.trim().slice(0, 200) || `git exited ${String(result.code)}`;

/** What git says about the head, the working copy and whether HEAD is on a branch. An unreadable one is an `error`. */
async function readGit(input: ReadyFactsInput): Promise<GitFact> {
    const [head, status, branch] = await Promise.all([
        input.exec('git', ['rev-parse', 'HEAD']),
        input.exec('git', ['status', '--porcelain']),
        input.exec('git', ['symbolic-ref', '--quiet', 'HEAD']),
    ]);

    if (head.code !== 0) {
        return { kind: 'error', detail: `rev-parse HEAD: ${failureOf(head)}` };
    }

    if (status.code !== 0) {
        return { kind: 'error', detail: `status: ${failureOf(status)}` };
    }

    // `symbolic-ref --quiet` exits 1 and prints nothing for a detached HEAD, and fails otherwise for a real error.
    if (branch.code !== 0 && branch.code !== 1) {
        return { kind: 'error', detail: `symbolic-ref: ${failureOf(branch)}` };
    }

    return { kind: 'ok', head: head.stdout.trim(), dirty: status.stdout.trim() !== '', detached: branch.code === 1 };
}

/**
 * Reads every fact the gate needs.
 *
 * @param input - The tool port and the run's environment.
 * @returns The facts. A tool failure shows up as an `error`, `unread` or `failed` fact, never as a throw.
 */
export async function collectReadyFacts(input: ReadyFactsInput): Promise<ReadyFacts> {
    const { env } = input;
    const common = {
        inCi: (env['GITHUB_ACTIONS'] ?? '') !== '',
        turboScmBase: env['TURBO_SCM_BASE'],
        git: await readGit(input),
    };

    if (env['MAESTRO_DIAGNOSIS'] !== undefined) {
        // A diagnosis run asks GitHub nothing. Its commit must be an ancestor of the origin/main fetched just now:
        // the local `main` can hold a branch commit, so it is never the reference.
        const fetched = await input.exec('git', ['fetch', 'origin', 'main:refs/remotes/origin/main']);
        const ancestry =
            fetched.code === 0
                ? await input.exec('git', ['merge-base', '--is-ancestor', 'HEAD', 'origin/main'])
                : undefined;

        return {
            ...common,
            run: 'diagnosis',
            reason: env['MAESTRO_DIAGNOSIS'],
            fetch: fetched.code === 0 ? 'ok' : 'failed',
            onOriginMain: ancestry?.code === 0,
        };
    }

    // With no readable head or a detached one the gate refuses before it looks at the PR: ask GitHub nothing.
    if (common.git.kind === 'error' || common.git.detached) {
        return { ...common, run: 'normal', pr: { kind: 'none' } };
    }

    const read = await readPr(input);

    if ('absent' in read) {
        return { ...common, run: 'normal', pr: read.absent };
    }

    const { json } = read;
    const fetched = await input.exec('git', ['fetch', 'origin', json.baseRefOid]);
    const namedFlow = input.flows?.length === 1 ? input.flows.at(0) : undefined;
    // Only a draft that names one flow can use the waiver, so only then is the diff read.
    const diffNeeded = json.isDraft && namedFlow !== undefined && fetched.code === 0;

    return {
        ...common,
        run: 'normal',
        pr: {
            kind: 'found',
            state: json.state,
            isDraft: json.isDraft,
            headRefOid: json.headRefOid,
            ci: ciOf(json),
            fetch: fetched.code === 0 ? 'ok' : 'failed',
            namedFlowFile: namedFlow === undefined ? undefined : input.flowFileOf(namedFlow),
            changedFiles: diffNeeded ? await changedFilesOf(input, json.baseRefOid) : 'unread',
        },
    };
}
