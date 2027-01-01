/**
 * The planner runs every flow for the workflows it declares and none for the rest, so the declared list must be exactly
 * the set that reaches a device run, in both directions.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { DEVICE_WORKFLOWS, isTestFile } from '@kitchensink/e2e-plan/impactPolicy';
import { describe, expect, it } from 'vitest';

import { deviceWorkflows } from './deviceWorkflows.js';
import { withoutComments } from './sourceComments.js';

const repo = resolve(import.meta.dirname, '../../../..');

/** The door, the runner and the local stack. The policy is left out: a list that found itself could never go stale. */
const SCRIPT_ROOTS = [
    'packages/tools/local-sandbox',
    'packages/tools/e2ePlan/bin',
    'packages/tools/e2ePlan/src',
    'packages/apps/commise/mobile/tests/e2e',
    'infra',
];

/** The workflows a device job waits on with `gh run list`, which the workflow texts do not show as a call. */
const WAITED_ON = ['.github/workflows/sandbox-identity-deploy.yml'];

const tracked = (...paths: readonly string[]): readonly string[] =>
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- git is found on PATH; it is the developer's own
    execFileSync('git', ['ls-files', '-z', '--', ...paths], { cwd: repo, encoding: 'utf8' })
        .split('\0')
        .filter((file) => file !== '');

const read = (file: string): string => readFileSync(join(repo, file), 'utf8');

const call = (callee: string): string => `jobs:\n  a:\n    uses: ./.github/workflows/${callee}\n`;
const step = (run: string): string => `jobs:\n  a:\n    steps:\n      - run: ${run}\n`;

describe('the workflows that reach a device run', () => {
    it('are exactly the ones the planner declares', () => {
        const workflows = new Map(tracked('.github/workflows').map((file) => [file, read(file)]));
        const scripts = tracked(...SCRIPT_ROOTS)
            .filter((file) => !isTestFile(file) && !file.endsWith('.md'))
            .filter((file) => file !== 'packages/tools/e2ePlan/src/impactPolicy.ts')
            .map((file) => withoutComments(file, read(file)));

        // A renamed workflow would otherwise stay on the list and match nothing.
        expect(WAITED_ON.filter((file) => !workflows.has(file))).toEqual([]);
        expect(deviceWorkflows(workflows, scripts, WAITED_ON)).toEqual(
            [...DEVICE_WORKFLOWS].sort((a, b) => a.localeCompare(b)),
        );
    });

    const heavy = '.github/workflows/heavy.yml';
    const other = '.github/workflows/scan.yml';

    it('includes a workflow a door script names', () => {
        expect(deviceWorkflows(new Map([[other, step('echo')]]), [`grep X "$ROOT/${other}"`])).toEqual([other]);
    });

    it('includes a workflow with a step that runs flows, and every caller of it', () => {
        const workflows = new Map([
            [heavy, step('npm run maestro:lanes')],
            ['.github/workflows/mid.yml', call('heavy.yml')],
            ['.github/workflows/top.yml', call('mid.yml')],
            [other, step('npm run lint')],
        ]);

        expect(deviceWorkflows(workflows, [])).toEqual([
            heavy,
            '.github/workflows/mid.yml',
            '.github/workflows/top.yml',
        ]);
    });

    it('includes every workflow a device workflow calls, because the flows run against what it deploys', () => {
        const preview = '.github/workflows/preview.yml';
        const infra = '.github/workflows/infra.yml';
        const workflows = new Map([
            ['.github/workflows/top.yml', `jobs:\n  a:\n    uses: ./${preview}\n  b:\n    uses: ./${heavy}\n`],
            [heavy, step('npm run maestro:lanes')],
            [preview, call('infra.yml')],
            [infra, step('npx cdk deploy')],
            [other, call('infra.yml')],
        ]);

        // `other` calls what a device workflow calls, and reaches no device run itself.
        expect(deviceWorkflows(workflows, [])).toEqual([heavy, infra, preview, '.github/workflows/top.yml']);
    });

    it('includes a workflow a device job waits on, and what that one calls', () => {
        const waited = '.github/workflows/deploy.yml';
        const workflows = new Map([
            [waited, call('infra.yml')],
            ['.github/workflows/infra.yml', step('npx cdk deploy')],
        ]);

        expect(deviceWorkflows(workflows, [], [waited])).toEqual([waited, '.github/workflows/infra.yml']);
    });

    it('finds nothing for a workflow no script names and no step reaches, so a declared one would be stale', () => {
        expect(deviceWorkflows(new Map([[other, step('npm run lint')]]), ['echo'])).toEqual([]);
    });
});
