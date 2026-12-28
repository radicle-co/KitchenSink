/**
 * The door's half of the source rule (SELECT-R13, ADR-0086): when the planner runs every flow only for source files its
 * graph cannot place, the door builds the app's release bundle and, if the bundle holds none of them, runs what the
 * planner offered instead. Every doubt keeps every flow.
 *
 * @pattern Policy module — {@link absentFromBundle} decides; {@link bundleSources} is the adapter over the bundle export.
 */
import { spawn } from 'node:child_process';
import { globSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { PlanJson } from '@kitchensink/e2e-plan/runPlan';
import { z } from 'zod';

import type { LanePlatform } from './laneTypes.js';
import { processGroup } from './stopGroups.js';

/** A source every bundle of the app lists, so its absence means the map's paths are not what we read them as. */
export const APP_ENTRY = 'packages/apps/commise/mobile/App.tsx';
const EXPORT_TIMEOUT_MS = 180_000;
const sourceMap = z.object({ sources: z.array(z.string()) });

interface RunOptions {
    readonly cwd?: string;
    readonly env?: NodeJS.ProcessEnv;
    readonly timeoutMs?: number;
}

type Run = (command: string, args: readonly string[], options: RunOptions) => Promise<void>;

/**
 * Runs a command in its own process group, and kills the group when it outlives its time, so no bundler worker stays.
 *
 * @sideEffect Spawns and signals processes.
 */
export const runInGroup: Run = (command, args, { cwd, env, timeoutMs = EXPORT_TIMEOUT_MS }) =>
    new Promise((resolve, reject) => {
        const child = spawn(command, [...args], { cwd, env, stdio: 'ignore', detached: true });
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;

            if (child.pid !== undefined) {
                processGroup(child.pid).stop('SIGKILL');
            }
        }, timeoutMs);

        child.once('error', (error) => {
            clearTimeout(timer);
            reject(error);
        });
        child.once('close', (code) => {
            clearTimeout(timer);

            if (timedOut) {
                reject(new Error(`${command} timed out after ${String(timeoutMs)} ms`));
            } else if (code !== 0) {
                reject(new Error(`${command} exit ${String(code)}`));
            } else {
                resolve();
            }
        });
    });

/**
 * The sources of the release bundle the platform's test app is built from, as repo paths.
 *
 * @sideEffect Runs `expo export`, and writes and removes a temporary folder.
 */
export async function bundleSources(
    platform: LanePlatform,
    env: NodeJS.ProcessEnv,
    repo: string,
    run: Run = runInGroup,
): Promise<readonly string[]> {
    const out = mkdtempSync(join(tmpdir(), 'sourceRule-'));

    try {
        // The test app's own script, so the bundle has the files the test app has and not the shipped ones.
        const script = join(repo, 'packages/apps/commise/mobile/scripts/buildTestApp.sh');

        await run('bash', [script, 'export-bundle', platform, out], { env });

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
 * Whether the bundle proves that none of the files ships. Every doubt says no: a map without the app's entry, a package
 * the map lists no source of by its repo path (so a file of it would read as absent whatever it did), and a package the
 * bundle reads built files from (`dist`), which may have been built before a file was added.
 */
export function absentFromBundle(files: readonly string[], sources: readonly string[]): boolean {
    const listed = new Set(sources);

    const cleared = (file: string): boolean => {
        const [owner] = file.split('/src/');

        return (
            !listed.has(file) &&
            sources.some((source) => source.startsWith(`${owner}/src/`)) &&
            !sources.some((source) => source.startsWith(`${owner}/dist/`))
        );
    };

    return listed.has(APP_ENTRY) && files.every(cleared);
}

/**
 * @param plan - The planner's answer for a phone platform.
 * @param sources - Builds the bundle and lists its sources; called only when the plan offers a narrowed set.
 * @param log - Where the reason for keeping every flow goes.
 * @returns The plan, narrowed when the bundle holds none of the unplaced files.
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
        mobile: { kind: 'some', ids },
        skipped: [...(plan.skipped ?? []), ...files].sort((a, b) => a.localeCompare(b)),
    };
}
