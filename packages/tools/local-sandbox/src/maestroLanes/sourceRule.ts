/**
 * The door's half of the source rule (SELECT-R13, ADR-0086): when the planner runs every flow only for source files its
 * graph cannot place, the door builds the app's release bundle and, if the bundle holds none of them, runs what the
 * planner offered instead. Every doubt keeps every flow.
 *
 * @pattern Adapter — {@link bundleSources} over the bundle export; the planner package's `absentFromBundle` decides.
 */
import { spawn } from 'node:child_process';
import { globSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { absentFromBundle } from '@kitchensink/e2e-plan/bundleCandidate';
import type { PlanJson } from '@kitchensink/e2e-plan/runPlan';
import { z } from 'zod';

import type { LanePlatform } from './laneTypes.js';
import { processGroup } from './stopGroups.js';

const EXPORT_TIMEOUT_MS = 180_000;
/** How much of a failed command's error output its error keeps. */
const ERROR_TAIL = 2_000;
const sourceMap = z.object({ sources: z.array(z.string()) });

interface RunOptions {
    readonly cwd?: string;
    readonly env?: NodeJS.ProcessEnv;
    readonly timeoutMs?: number;
    /** Aborting it kills the command's group. */
    readonly signal?: AbortSignal;
}

type Run = (command: string, args: readonly string[], options: RunOptions) => Promise<void>;

/**
 * Runs a command in its own process group, and kills the group when it outlives its time or its signal aborts, so no
 * bundler worker stays.
 *
 * @sideEffect Spawns and signals processes.
 * @param command - The program.
 * @param args - Its arguments.
 * @param options - Folder, environment, time limit and abort signal.
 * @throws When the command cannot start, fails, or outlives its time; a failure carries the end of its error output.
 */
export const runInGroup: Run = (command, args, { cwd, env, signal, timeoutMs = EXPORT_TIMEOUT_MS }) =>
    new Promise((resolve, reject) => {
        const child = spawn(command, [...args], { cwd, env, stdio: ['ignore', 'ignore', 'pipe'], detached: true });
        let timedOut = false;
        let errors = '';

        const kill = (): void => {
            if (child.pid !== undefined) {
                processGroup(child.pid).stop('SIGKILL');
            }
        };

        const timer = setTimeout(() => {
            timedOut = true;
            kill();
        }, timeoutMs);

        const settle = (error?: Error): void => {
            clearTimeout(timer);
            signal?.removeEventListener('abort', kill);

            if (error === undefined) {
                resolve();
            } else {
                reject(error);
            }
        };

        signal?.addEventListener('abort', kill, { once: true });

        if (signal?.aborted === true) {
            kill();
        }

        child.stderr.on('data', (chunk: Buffer) => {
            errors = (errors + chunk.toString()).slice(-ERROR_TAIL);
        });
        child.once('error', settle);
        child.once('close', (code) => {
            if (timedOut) {
                settle(new Error(`${command} timed out after ${String(timeoutMs)} ms`));
            } else if (code !== 0) {
                settle(new Error(`${command} exit ${String(code)}: ${errors.trim()}`));
            } else {
                settle();
            }
        });
    });

/**
 * The sources of the release bundle the platform's test app is built from, as repo paths.
 *
 * @sideEffect Runs `expo export`, and writes and removes a temporary folder.
 * @param platform - The platform whose test app is built.
 * @param env - The environment of the export.
 * @param repo - The repository root.
 * @param signal - Aborting it stops the export.
 * @param run - Runs the export.
 * @returns The sources as repo paths.
 * @throws When the export fails or its source map cannot be read.
 */
export async function bundleSources(
    platform: LanePlatform,
    env: NodeJS.ProcessEnv,
    repo: string,
    signal?: AbortSignal,
    run: Run = runInGroup,
): Promise<readonly string[]> {
    const out = mkdtempSync(join(tmpdir(), 'sourceRule-'));

    try {
        // The test app's own script, so the bundle has the files the test app has and not the shipped ones.
        const script = join(repo, 'packages/apps/commise/mobile/scripts/buildTestApp.sh');

        await run('bash', [script, 'export-bundle', platform, out], {
            env,
            ...(signal === undefined ? {} : { signal }),
        });

        return globSync('**/*.map', { cwd: out }).flatMap((file) =>
            sourceMap
                .parse(JSON.parse(readFileSync(join(out, file), 'utf8')))
                .sources.map((source) => source.replace(/^\//u, '')),
        );
    } finally {
        rmSync(out, { recursive: true, force: true });
    }
}

/**
 * @param plan - The planner's answer for a phone platform.
 * @param sources - Builds the bundle and lists its sources; called only when the plan offers a narrowed set.
 * @param log - Where the reason for keeping every flow goes.
 * @returns The plan, narrowed when the bundle holds none of the unplaced files; a narrowed plan offers nothing more.
 */
export async function withSourceRule(
    plan: PlanJson,
    sources: () => Promise<readonly string[]>,
    log: (line: string) => void,
): Promise<PlanJson> {
    if (plan.unbundled === undefined) {
        return plan;
    }

    const { files, ids } = plan.unbundled;

    try {
        if (!absentFromBundle(files, await sources())) {
            log(`the app bundle does not clear ${files.join(', ')}, so every flow runs`);

            return plan;
        }
    } catch (error) {
        log(`the app bundle could not be built, so every flow runs (${String(error)})`);

        return plan;
    }

    return {
        ...plan,
        // The offer is taken, so the narrowed plan carries none.
        unbundled: undefined,
        mobile: { kind: 'some', ids },
        skipped: [...(plan.skipped ?? []), ...files].sort((a, b) => a.localeCompare(b)),
    };
}
