/**
 * Collects the facts the ready gate decides on (`readyGate.ts`): what GitHub says about the branch's PR and its final CI
 * check, what git says about the head and the working copy, and whether the base commit was fetched.
 *
 * Every answer becomes a fact. What cannot be read becomes an `error` or `failed` fact, never a ready one, so a failing
 * tool can only refuse a run. A diagnosis run asks GitHub nothing: it needs the fetched origin/main and the ancestry.
 *
 * @pattern Adapter — `gh` and `git` behind one `exec` port, read into the plain facts of `readyGate.ts`
 * @sideEffect Runs `gh` and `git`, and fetches from origin.
 */
import { z } from 'zod';

import type { PrFact, ReadyFacts } from './readyGate.js';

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

/** The name of the check run that is the pull request's one CI verdict. */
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

function ciOf(pr: PrJson): ReadyFacts['ci'] {
    const check = pr.statusCheckRollup.find((entry) => entry.name === CI_VERDICT_CHECK);

    if (check === undefined) {
        return 'missing';
    }

    if (check.status !== undefined && check.status !== 'COMPLETED' && (check.conclusion ?? '') === '') {
        return 'pending';
    }

    return check.conclusion === 'SUCCESS' ? 'success' : 'failure';
}

type PrRead = { readonly fact: PrFact; readonly json?: PrJson };

async function readPr(input: ReadyFactsInput): Promise<PrRead> {
    const result = await input.exec('gh', [
        'pr',
        'view',
        '--json',
        'state,isDraft,headRefOid,baseRefOid,statusCheckRollup',
    ]);

    if (result.code !== 0) {
        return /no pull requests? found|no remote for/iu.test(result.stderr)
            ? { fact: { kind: 'none' } }
            : {
                  fact: {
                      kind: 'error',
                      detail: result.stderr.trim().slice(0, 200) || `gh exited ${String(result.code)}`,
                  },
              };
    }

    let raw: unknown;

    try {
        raw = JSON.parse(result.stdout);
    } catch {
        return { fact: { kind: 'error', detail: 'gh printed something that is not JSON' } };
    }

    const parsed = PrJson.safeParse(raw);

    if (!parsed.success) {
        return { fact: { kind: 'error', detail: 'gh printed a PR this door does not understand' } };
    }

    const { state, isDraft, headRefOid } = parsed.data;

    return { fact: { kind: 'found', state, isDraft, headRefOid }, json: parsed.data };
}

/** Whether the branch's diff against its merge base changes the file of the one flow the run names (R5). */
async function flowFileChanged(input: ReadyFactsInput, baseRefOid: string): Promise<boolean> {
    const only = input.flows?.length === 1 ? input.flows.at(0) : undefined;

    if (only === undefined) {
        return false;
    }

    const base = await input.exec('git', ['merge-base', baseRefOid, 'HEAD']);

    if (base.code !== 0) {
        return false;
    }

    const diff = await input.exec('git', ['diff', '--name-only', base.stdout.trim(), 'HEAD']);

    return diff.code === 0 && diff.stdout.split('\n').includes(input.flowFileOf(only));
}

async function mustRead(input: ReadyFactsInput, args: readonly string[], what: string): Promise<string> {
    const result = await input.exec('git', args);

    if (result.code !== 0) {
        throw new Error(`maestro:lanes: git ${what} failed (${result.stderr.trim().slice(0, 200)}), so no run starts`);
    }

    return result.stdout;
}

/**
 * Reads every fact the gate needs.
 *
 * @param input - The tool port and the run's environment.
 * @returns The facts. A tool failure shows up as an `error` or `failed` fact.
 * @throws {Error} When git cannot say what the head or the working copy is: no verdict can be made.
 */
export async function collectReadyFacts(input: ReadyFactsInput): Promise<ReadyFacts> {
    const { env } = input;
    const diagnosisRequested = env['MAESTRO_DIAGNOSIS'] !== undefined;
    const common = {
        inCi: (env['GITHUB_ACTIONS'] ?? '') !== '',
        turboScmBase: env['TURBO_SCM_BASE'],
        diagnosisRequested,
        diagnosisReason: env['MAESTRO_DIAGNOSIS'] ?? '',
        localHead: (await mustRead(input, ['rev-parse', 'HEAD'], 'rev-parse HEAD')).trim(),
        dirty: (await mustRead(input, ['status', '--porcelain'], 'status')).trim() !== '',
    };

    if (diagnosisRequested) {
        // A diagnosis run asks GitHub nothing. Its commit must be an ancestor of the origin/main fetched just now:
        // the local `main` can hold a branch commit, so it is never the reference.
        const fetched = await input.exec('git', ['fetch', 'origin', 'main:refs/remotes/origin/main']);
        const ancestry =
            fetched.code === 0
                ? await input.exec('git', ['merge-base', '--is-ancestor', 'HEAD', 'origin/main'])
                : undefined;

        return {
            ...common,
            pr: { kind: 'none' },
            ci: 'missing',
            fetch: fetched.code === 0 ? 'ok' : 'failed',
            commitOnOriginMain: ancestry?.code === 0,
            flowFileRun: false,
        };
    }

    const { fact, json } = await readPr(input);

    if (json === undefined) {
        return { ...common, pr: fact, ci: 'missing', fetch: 'ok', commitOnOriginMain: false, flowFileRun: false };
    }

    const fetched = await input.exec('git', ['fetch', 'origin', json.baseRefOid]);

    return {
        ...common,
        pr: fact,
        ci: ciOf(json),
        fetch: fetched.code === 0 ? 'ok' : 'failed',
        commitOnOriginMain: false,
        flowFileRun: json.isDraft && fetched.code === 0 && (await flowFileChanged(input, json.baseRefOid)),
    };
}
