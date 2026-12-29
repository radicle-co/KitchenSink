/**
 * Which workflow files reach a device run (SELECT-R13, the workflow rule): those a door, runner or stack script names,
 * those with a step that builds the phone app or runs a flow, and every workflow that calls one of them. Then, downward:
 * what those call and what a device job waits on, and what that calls, because the flows run against what they deploy.
 *
 * @pattern Specification — a pure fixpoint over the workflow texts and the script texts
 */
import { parse } from 'yaml';

const WORKFLOWS = '.github/workflows/';
const NAMED = /\.github\/workflows\/[\w.-]+\.ya?ml/gu;
const DEVICE_STEP = /buildTestApp\.sh|maestro:lanes|runMaestroFlows|\bmaestro test\b|test:e2e:(?:android|ios|mobile)/u;

interface Job {
    readonly uses?: string;
    readonly steps?: readonly { readonly run?: string; readonly with?: { readonly script?: string } }[];
}

const jobsOf = (workflows: ReadonlyMap<string, string>): ReadonlyMap<string, readonly Job[]> =>
    new Map(
        [...workflows].map(([path, text]) => [
            path,
            Object.values((parse(text) as { jobs?: Record<string, Job> }).jobs ?? {}),
        ]),
    );

const calleesOf = (jobs: readonly Job[]): readonly string[] =>
    jobs.flatMap((job) => (job.uses?.startsWith(`./${WORKFLOWS}`) === true ? [job.uses.slice(2)] : []));

/**
 * The workflows that START a device run: a device step, a script that names them, and every caller of those. What such
 * a workflow calls or waits on is not here, because it starts nothing.
 *
 * @param workflows - Repo-relative workflow path to its YAML text.
 * @param scripts - The text of each door, runner and stack file, comments removed.
 * @returns The workflow paths. Pure.
 */
export function reachesDeviceRun(
    workflows: ReadonlyMap<string, string>,
    scripts: readonly string[],
): ReadonlySet<string> {
    const jobs = jobsOf(workflows);
    const found = new Set(scripts.flatMap((text) => text.match(NAMED) ?? []));

    for (const [path, own] of jobs) {
        const runs = own
            .flatMap((job) => job.steps ?? [])
            .map((step) => `${step.run ?? ''}\n${step.with?.script ?? ''}`);

        if (runs.some((run) => DEVICE_STEP.test(run))) {
            found.add(path);
        }
    }

    for (let size = -1; size !== found.size;) {
        size = found.size;
        [...jobs]
            .filter(([, own]) => calleesOf(own).some((callee) => found.has(callee)))
            .forEach(([path]) => found.add(path));
    }

    return found;
}

/**
 * @param workflows - Repo-relative workflow path to its YAML text.
 * @param scripts - The text of each door, runner and stack file, comments removed.
 * @param waitedOn - The workflows a device job waits on by name, which no `uses:` shows.
 * @returns The workflow paths that reach a device run, sorted.
 */
export function deviceWorkflows(
    workflows: ReadonlyMap<string, string>,
    scripts: readonly string[],
    waitedOn: readonly string[] = [],
): readonly string[] {
    const jobs = jobsOf(workflows);
    const found = new Set(reachesDeviceRun(workflows, scripts));

    waitedOn.forEach((path) => found.add(path));

    // A set walks what is added to it while it is walked, so this reaches every callee of a callee.
    for (const path of found) {
        calleesOf(jobs.get(path) ?? []).forEach((callee) => found.add(callee));
    }

    return [...found].sort((a, b) => a.localeCompare(b));
}
