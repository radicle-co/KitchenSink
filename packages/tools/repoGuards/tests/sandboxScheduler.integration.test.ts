// @vitest-environment node
/**
 * Integration: `.github/scripts/sandboxScheduler.sh` — the ONE way a workflow drives the sandbox scheduler (ADR-0060).
 *
 * Executed for real, with `aws` stubbed on `PATH`, because what matters is shell behaviour no static reader sees:
 *
 * - `aws lambda invoke` EXITS 0 WHEN THE FUNCTION THREW. The failure is in `FunctionError`, not the exit status, so
 *   a caller that trusts the status reports a scheduler that never ran as a success.
 * - a `start` takes exactly one PR token, built and checked HERE before it reaches a payload; anything else is
 *   refused without an invoke, because a start the function cannot parse used to mean "start everything".
 * - an absent scheduler is a FAILURE: a sync that cannot run leaves every scheduled job off while the sandbox is up,
 *   which is the "configured, reports nothing" failure this repository keeps paying for.
 * - Amazon's "too many requests" answer is tried again for `sync` only, and every other fault ends red after one call.
 *   `sleep` is stubbed on `PATH` too, so the waits are recorded and no test really waits.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
    SchedulerRunFailedError,
    type SchedulerSummary,
} from '../../../infra/global/lib/sandbox-scheduler/scheduler.js';
import { repoRoot } from '../__tests__/serviceSources.js';

const SCRIPT = path.join(repoRoot, '.github/scripts/sandboxScheduler.sh');
const workspaces: string[] = [];

afterAll(() => {
    for (const dir of workspaces) {
        rmSync(dir, { recursive: true, force: true });
    }
});

/** How the stubbed account answers. */
interface Account {
    /** The exported function name, or `undefined` for an absent scheduler stack. */
    readonly functionName?: string;
    /** What the function returns (written to the invoke's outfile). */
    readonly response?: string;
    /** The CLI's `FunctionError` (`Unhandled` when the handler threw). */
    readonly functionError?: string;
    /** The CLI's own exit status for the invoke. */
    readonly invokeExit?: number;
    /** One answer per export lookup, in order; the last one repeats. Default: `functionName`. */
    readonly lookups?: readonly CliAnswer[];
    /** One answer per invoke, in order; the last one repeats. Default: the three invoke fields above. */
    readonly invokes?: readonly CliAnswer[];
}

/** What one stubbed `aws` call does. */
interface CliAnswer {
    readonly exit?: number;
    readonly stdout?: string;
    readonly stderr?: string;
    /** Invoke only: what lands in the outfile. */
    readonly response?: string;
}

/** Write one answer directory per call, named `<kind>.<n>`, which the stub reads back. */
function writeAnswers(workspace: string, kind: string, answers: readonly CliAnswer[]): void {
    answers.forEach((answer, index) => {
        const dir = path.join(workspace, `${kind}.${index + 1}`);
        mkdirSync(dir);
        writeFileSync(path.join(dir, 'exit'), String(answer.exit ?? 0));
        writeFileSync(path.join(dir, 'stdout'), `${answer.stdout ?? 'None'}\n`);
        writeFileSync(path.join(dir, 'stderr'), answer.stderr ?? '');
        writeFileSync(path.join(dir, 'response'), answer.response ?? '');
    });
}

/** The non-empty lines of a file the stubs append to, or none. */
function loggedLines(file: string): string[] {
    return existsSync(file)
        ? readFileSync(file, 'utf8')
              .split('\n')
              .filter((line) => line.length > 0)
        : [];
}

/**
 * Run the script against a stubbed `aws`.
 *
 * @returns The exit status, both streams, and every payload the stub was invoked with.
 */
function run(
    args: readonly string[],
    account: Account = {},
): {
    readonly status: number | null;
    readonly stdout: string;
    readonly stderr: string;
    readonly payloads: readonly unknown[];
    readonly invokedFunction: string | undefined;
    readonly lookups: number;
    readonly invokes: number;
    readonly waits: readonly string[];
} {
    const workspace = mkdtempSync(path.join(tmpdir(), 'sandbox-scheduler-'));
    workspaces.push(workspace);
    const payloadLog = path.join(workspace, 'payloads');
    const functionLog = path.join(workspace, 'function');

    writeAnswers(workspace, 'lookup', account.lookups ?? [{ stdout: account.functionName ?? 'None' }]);
    writeAnswers(
        workspace,
        'invoke',
        account.invokes ?? [
            {
                exit: account.invokeExit ?? 0,
                stdout: account.functionError ?? 'None',
                response: account.response ?? '{"action":"sync","warnings":[],"errors":[]}',
            },
        ],
    );

    writeFileSync(
        path.join(workspace, 'aws'),
        `#!/usr/bin/env bash
set -u
# The answer directory of this call: the n-th, or the last one written.
answer() {
    local n=$(($(cat "${workspace}/$1.count" 2>/dev/null || echo 0) + 1))
    echo "$n" >"${workspace}/$1.count"
    while [ ! -d "${workspace}/$1.$n" ]; do n=$((n - 1)); done
    echo "${workspace}/$1.$n"
}
reply() {
    cat "$1/stderr" >&2
    cat "$1/stdout"
    exit "$(cat "$1/exit")"
}
if [ "$1" = cloudformation ] && [ "$2" = list-exports ]; then
    reply "$(answer lookup)"
fi
if [ "$1" = lambda ] && [ "$2" = invoke ]; then
    out="\${@: -1}"
    while [ "$#" -gt 0 ]; do
        case "$1" in
            --payload) printf '%s\\n' "$2" >>"${payloadLog}"; shift 2 ;;
            --function-name) printf '%s' "$2" >"${functionLog}"; shift 2 ;;
            *) shift ;;
        esac
    done
    dir=$(answer invoke)
    cat "$dir/response" >"$out"
    reply "$dir"
fi
echo "unexpected aws call: $*" >&2
exit 99
`,
    );
    writeFileSync(path.join(workspace, 'sleep'), `#!/usr/bin/env bash\necho "$*" >>"${workspace}/waits"\n`);
    chmodSync(path.join(workspace, 'sleep'), 0o755);
    chmodSync(path.join(workspace, 'aws'), 0o755);

    const result = spawnSync('bash', [SCRIPT, ...args], {
        cwd: repoRoot,
        encoding: 'utf8',
        env: { PATH: `${workspace}:${process.env['PATH'] ?? ''}`, HOME: workspace },
    });
    const calls = (kind: string): number => Number(loggedLines(path.join(workspace, `${kind}.count`))[0] ?? 0);

    return {
        status: result.status,
        stdout: result.stdout,
        stderr: result.stderr,
        payloads: loggedLines(payloadLog).map((line) => JSON.parse(line) as unknown),
        invokedFunction: existsSync(functionLog) ? readFileSync(functionLog, 'utf8') : undefined,
        lookups: calls('lookup'),
        invokes: calls('invoke'),
        waits: loggedLines(path.join(workspace, 'waits')),
    };
}

const LIVE = { functionName: 'kitchensink-sandbox-scheduler-SandboxSchedulerFunction-abc' } as const;

describe('sandboxScheduler.sh', () => {
    it('sync: invokes the exported scheduler with exactly {"action":"sync"} and succeeds on a clean run', () => {
        const result = run(['sync', 'us-east-1'], LIVE);

        expect(result.status).toBe(0);
        expect(result.invokedFunction).toBe(LIVE.functionName);
        expect(result.payloads).toEqual([{ action: 'sync' }]);
    });

    it('start: carries exactly the one PR token', () => {
        const result = run(['start', 'pr-7', 'us-east-1'], LIVE);

        expect(result.status).toBe(0);
        expect(result.payloads).toEqual([{ action: 'start', stage: 'pr-7' }]);
    });

    it.each([['sandbox'], ['prod'], ['pr-07'], ['pr-'], ['pr-7-sandbox'], ['pr-7;rm'], ['']])(
        '⛔ refuses start %j with exit 2 and never invokes',
        (stage) => {
            const result = run(['start', stage, 'us-east-1'], LIVE);

            expect(result.status).toBe(2);
            expect(result.payloads).toEqual([]);
        },
    );

    it('refuses an unknown verb with exit 2 and never invokes', () => {
        const result = run(['stop', 'us-east-1'], LIVE);

        // `stop` belongs to the midnight schedule alone; no workflow may issue it.
        expect(result.status).toBe(2);
        expect(result.payloads).toEqual([]);
    });

    it('⛔ fails when the scheduler is not deployed — a sync that cannot run leaves every job off', () => {
        const result = run(['sync', 'us-east-1'], {});

        expect(result.status).toBe(1);
        expect(result.payloads).toEqual([]);
        expect(result.stderr).toContain('::error::');
    });

    it('⛔ fails when the FUNCTION threw, although `aws lambda invoke` itself exited 0', () => {
        const result = run(['sync', 'us-east-1'], {
            ...LIVE,
            functionError: 'Unhandled',
            response: '{"errorType":"SchedulerRunFailedError","errorMessage":"sandbox-scheduler sync failed: rule x"}',
        });

        expect(result.status).toBe(1);
        expect(result.stderr).toContain('SchedulerRunFailedError');
    });

    it('fails when the invoke itself failed', () => {
        expect(run(['sync', 'us-east-1'], { ...LIVE, invokeExit: 255 }).status).toBe(1);
    });

    it('surfaces each warning as a workflow annotation and still succeeds', () => {
        const result = run(['sync', 'us-east-1'], {
            ...LIVE,
            response: '{"action":"sync","warnings":["sync: pr-7 is serving and owns no scheduled rule"],"errors":[]}',
        });

        expect(result.status).toBe(0);
        expect(result.stdout).toContain('::warning::sync: pr-7 is serving and owns no scheduled rule');
    });
});

/** The AWS CLI's own line for a failed call. */
const cliError = (code: string, operation: string, message: string): CliAnswer => ({
    exit: 254,
    stderr: `\nAn error occurred (${code}) when calling the ${operation} operation (reached max retries: 2): ${message}\n`,
});

/** The function threw: the CLI exits 0 and reports `FunctionError`. */
const thrown = (errorType: string, errorMessage: string, trace: readonly string[] = []): CliAnswer => ({
    stdout: 'Unhandled',
    response: JSON.stringify({ errorType, errorMessage, trace }),
});

/** The function's list of several failures, with its text made by the real error class. */
function failedRules(...errors: string[]): CliAnswer {
    const none = { acted: [], skipped: [] };
    const summary: SchedulerSummary = {
        action: 'sync',
        rds: none,
        ecs: none,
        nat: none,
        rules: none,
        reclaim: none,
        warnings: [],
        errors,
    };
    const error = new SchedulerRunFailedError(summary);

    return thrown(error.name, error.message);
}

const GOOD: CliAnswer = { response: '{"action":"sync","warnings":[],"errors":[]}' };
const FOUND: CliAnswer = { stdout: LIVE.functionName };
const LOOKUP_BUSY = cliError('Throttling', 'ListExports', 'Rate exceeded');
const FUNCTION_BUSY = thrown('Throttling', 'Rate exceeded', ['at Request.extractError']);

type Busy = readonly [string, 'lookups' | 'invokes', CliAnswer, string];

/** Every form of "too many requests", with its literal text. */
const BUSY_FORMS: readonly Busy[] = [
    ['the lookup', 'lookups', LOOKUP_BUSY, 'Rate exceeded'],
    [
        'the lookup, small and capital letters',
        'lookups',
        cliError('throttling', 'ListExports', 'rate EXCEEDED'),
        'rate EXCEEDED',
    ],
    ['the call', 'invokes', cliError('TooManyRequestsException', 'Invoke', 'Rate Exceeded.'), 'Rate Exceeded.'],
    [
        'the call, without "Rate"',
        'invokes',
        cliError('TooManyRequestsException', 'Invoke', 'Too Many Requests'),
        'Too Many Requests',
    ],
    ['one raw fault of the function', 'invokes', FUNCTION_BUSY, 'Rate exceeded'],
    [
        "EC2's raw fault",
        'invokes',
        thrown('RequestLimitExceeded', 'Request limit exceeded.'),
        'Request limit exceeded.',
    ],
    ['a list of one', 'invokes', failedRules('rule enable a: Rate exceeded'), 'Rate exceeded'],
    [
        'a list of several',
        'invokes',
        failedRules('rule enable a: Rate exceeded.', 'rule disable b: Request limit exceeded.'),
        'Request limit exceeded.',
    ],
];

describe('sandboxScheduler.sh: Amazon answers "too many requests"', () => {
    it.each(BUSY_FORMS)('sync: waits and tries again when %s is busy', (_form, call, busy, words) => {
        const account =
            call === 'lookups' ? { lookups: [busy, FOUND], invokes: [GOOD] } : { ...LIVE, invokes: [busy, GOOD] };
        const result = run(['sync', 'us-east-1'], account);

        expect(result.status).toBe(0);
        expect(result[call]).toBe(2);
        expect(result.waits).toEqual(['5']);
        expect(result.stdout).toMatch(new RegExp(`try 1 of 5.*5 seconds.*${RegExp.escape(words)}`, 'u'));
        // A run that ends green carries no error annotation, in either stream.
        expect(result.stdout + result.stderr).not.toContain('::error::');
    });

    it('sync: ends red after the fifth try, with growing waits and Amazon’s words', () => {
        const result = run(['sync', 'us-east-1'], { ...LIVE, invokes: [FUNCTION_BUSY] });

        expect(result.status).toBe(1);
        expect(result.invokes).toBe(5);
        expect(result.waits).toEqual(['5', '10', '20', '40']);
        expect(result.stderr).toMatch(/::error::.*Rate exceeded/u);
    });

    it('sync: a lookup that stays busy never reads as "not deployed"', () => {
        const result = run(['sync', 'us-east-1'], { lookups: [LOOKUP_BUSY] });

        expect(result.status).toBe(1);
        expect(result.lookups).toBe(5);
        expect(result.invokes).toBe(0);
        expect(result.stderr).toMatch(/::error::.*Rate exceeded/u);
        expect(result.stdout + result.stderr).not.toContain('not deployed');
    });

    it.each<[string, Account, number]>([
        ['access is denied at the lookup', { lookups: [cliError('AccessDenied', 'ListExports', 'no')] }, 0],
        ['access is denied at the call', { ...LIVE, invokes: [cliError('AccessDeniedException', 'Invoke', 'no')] }, 1],
        [
            'the call times out without an answer',
            { ...LIVE, invokes: [{ exit: 255, stderr: 'Read timeout on endpoint URL\n' }] },
            1,
        ],
        [
            'a list holds a busy rule AND another fault',
            { ...LIVE, invokes: [failedRules('rule enable a: Rate exceeded', 'rule disable b: not authorized')] },
            1,
        ],
        ['a list holds no failure at all', { ...LIVE, invokes: [failedRules()] }, 1],
        [
            'a busy word stands only in the trace of another fault',
            { ...LIVE, invokes: [thrown('Error', 'boom', ['Throttling: Rate exceeded'])] },
            1,
        ],
        ['the answer is not JSON', { ...LIVE, invokes: [{ stdout: 'Unhandled', response: 'Rate exceeded' }] }, 1],
    ])('sync: ends red at once when %s', (_case, account, invokes) => {
        const result = run(['sync', 'us-east-1'], account);

        expect(result.status).toBe(1);
        expect(result.lookups).toBe(1);
        expect(result.invokes).toBe(invokes);
        expect(result.waits).toEqual([]);
        expect(result.stderr).toContain('::error::');
    });

    it('sync: shows the CLI’s own text for a fault that is not busy', () => {
        const result = run(['sync', 'us-east-1'], {
            ...LIVE,
            invokes: [cliError('AccessDeniedException', 'Invoke', 'no')],
        });

        expect(result.stderr).toContain('An error occurred (AccessDeniedException)');
    });

    it('sync: an export that is really absent is one lookup and still "not deployed"', () => {
        const result = run(['sync', 'us-east-1'], {});

        expect(result.lookups).toBe(1);
        expect(result.waits).toEqual([]);
        expect(result.stderr).toContain('not deployed');
    });

    it.each<[string, Account]>([
        ['the lookup', { lookups: [LOOKUP_BUSY] }],
        ['the call', { ...LIVE, invokes: [cliError('TooManyRequestsException', 'Invoke', 'Rate Exceeded.')] }],
        ['the function', { ...LIVE, invokes: [FUNCTION_BUSY] }],
    ])('start: is never tried again when %s is busy', (_where, account) => {
        const result = run(['start', 'pr-7', 'us-east-1'], account);

        expect(result.status).toBe(1);
        expect(result.lookups).toBe(1);
        expect(result.waits).toEqual([]);
        expect(result.stderr).toMatch(/::error::.*rate exceeded/iu);
        expect(result.stdout + result.stderr).not.toContain('not deployed');
    });
});
