/**
 * The real `Compute deploy flags` step of `prod-deploy.yml`, run as bash at the repository root, as Actions runs it.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

import { repoRoot } from './serviceSources.js';

const WORKFLOW = fileURLToPath(new URL('../../../../.github/workflows/prod-deploy.yml', import.meta.url));

export interface WorkflowStep {
    readonly name?: string;
    readonly run?: string;
    readonly id?: string;
    readonly uses?: string;
    readonly env?: Readonly<Record<string, unknown>>;
    readonly with?: Readonly<Record<string, unknown>>;
}

export interface Workflow {
    readonly on: { readonly push: { readonly paths: readonly string[] } };
    readonly jobs: Record<
        string,
        {
            readonly name?: string;
            readonly steps?: WorkflowStep[];
            readonly permissions?: Readonly<Record<string, string>>;
        }
    >;
}

/** An Actions expression, as it appears in an `env:` value. */
const EXPRESSION = /\$\{\{([^}]+)\}\}/g;

/** `prod-deploy.yml`, parsed. @sideEffect Reads the workflow file. */
export function workflow(): Workflow {
    return parse(readFileSync(WORKFLOW, 'utf8')) as Workflow;
}

/** The `Compute deploy flags` step. Found by its name. */
export function flagsStep(): WorkflowStep & { readonly run: string } {
    const steps = Object.values(workflow().jobs)[0]?.steps ?? [];
    const step = steps.find((candidate) => candidate.name === 'Compute deploy flags');

    if (step?.run === undefined) {
        throw new Error('prod-deploy.yml has no `Compute deploy flags` step — it is found by its name.');
    }

    return { ...step, run: step.run };
}

/**
 * Run the `Compute deploy flags` step as real bash and return its `$GITHUB_OUTPUT` as a map.
 *
 * `expressions` supplies every `${{ … }}` the step's `env:` block references; an unlisted one throws rather
 * than becoming an empty string, which is how an interpolation bug would otherwise hide.
 *
 * @sideEffect Spawns bash and writes to a temp directory.
 */
export function computeFlags(expressions: Readonly<Record<string, string>>): Record<string, string> {
    const step = flagsStep();

    // The inputs must arrive as environment DATA. An expression left in the body would be substituted into
    // the script text by Actions, which is exactly the template-injection shape this step was fixed to avoid.
    const inlined = [...step.run.matchAll(EXPRESSION)].map(([found]) => found);

    if (inlined.length > 0) {
        throw new Error(
            `the flags script interpolates ${inlined.join(', ')} directly into its body — route them through the ` +
                "step's `env:` block and read them as quoted shell variables instead",
        );
    }

    // Resolve the step's declared env: the same values Actions would compute, keyed by the real variable
    // names the script reads.
    const environment = Object.fromEntries(
        Object.entries(step.env ?? {}).map(([name, value]) => [
            name,
            String(value).replace(EXPRESSION, (_match, inner: string) => {
                const expression = inner.trim();

                if (!(expression in expressions)) {
                    throw new Error(
                        `The flags step declares ${name}: \${{ ${expression} }}, which this test does not ` +
                            'supply. Add it to the scenario rather than letting it resolve to an empty string.',
                    );
                }

                return expressions[expression];
            }),
        ]),
    );

    const directory = mkdtempSync(join(tmpdir(), 'prod-deploy-flags-'));

    try {
        const scriptPath = join(directory, 'flags.sh');
        const outputPath = join(directory, 'github_output');

        writeFileSync(scriptPath, step.run);
        writeFileSync(outputPath, '');

        // `-u` as well as `-e`: a variable the script reads but the step's `env:` block never declared must abort
        // loudly, not default to empty and quietly turn every flag `false`.
        //
        // ⚠️ `cwd` is the REPOSITORY ROOT, which is what Actions gives a step. The flags script shells out to
        // `.github/scripts/deployGate.sh` for the deploy-graph closure, so running from vitest's own cwd would
        // fail on a path that is correct in CI.
        const result = spawnSync('/bin/bash', ['-eu', scriptPath], {
            cwd: repoRoot,
            env: { ...process.env, ...environment, GITHUB_OUTPUT: outputPath },
            encoding: 'utf8',
        });

        if (result.status !== 0) {
            throw new Error(`flags script failed: ${result.stderr}`);
        }

        return Object.fromEntries(
            readFileSync(outputPath, 'utf8')
                .split('\n')
                .filter((line) => line.includes('='))
                .map((line) => {
                    const separator = line.indexOf('=');

                    return [line.slice(0, separator), line.slice(separator + 1)];
                }),
        );
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
}
