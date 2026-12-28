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
    const jobs = new Map(
        [...workflows].map(([path, text]) => [
            path,
            Object.values((parse(text) as { jobs?: Record<string, Job> }).jobs ?? {}),
        ]),
    );
    const found = new Set(scripts.flatMap((text) => text.match(NAMED) ?? []));

    for (const [path, own] of jobs) {
        const runs = own
            .flatMap((job) => job.steps ?? [])
            .map((step) => `${step.run ?? ''}\n${step.with?.script ?? ''}`);

        if (runs.some((run) => DEVICE_STEP.test(run))) {
            found.add(path);
        }
    }

    const callees = (path: string): readonly string[] =>
        (jobs.get(path) ?? []).flatMap((job) =>
            job.uses?.startsWith(`./${WORKFLOWS}`) === true ? [job.uses.slice(2)] : [],
        );

    for (let size = -1; size !== found.size;) {
        size = found.size;
        [...jobs.keys()]
            .filter((path) => callees(path).some((callee) => found.has(callee)))
            .forEach((path) => found.add(path));
    }

    waitedOn.forEach((path) => found.add(path));

    // A set walks what is added to it while it is walked, so this reaches every callee of a callee.
    for (const path of found) {
        callees(path).forEach((callee) => found.add(callee));
    }

    return [...found].sort((a, b) => a.localeCompare(b));
}
