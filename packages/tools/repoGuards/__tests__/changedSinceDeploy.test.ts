/**
 * Repo-wide guard: the PURE half of `.github/scripts/changedSinceDeploy.sh`, which says what a production run deploys.
 *
 * `decide` takes the event, the run's attempt and how the run's own commit stands to the last green deploy. The tests
 * execute the real script, because a TypeScript copy of the table could drift from the one CI runs. The `gh` and `git`
 * work is covered by `tests/changedSinceDeploy.integration.test.ts`.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { flagsStep, workflow } from './prodDeployFlags.js';

const SCRIPT = fileURLToPath(new URL('../../../../.github/scripts/changedSinceDeploy.sh', import.meta.url));

/**
 * Run `decide`.
 *
 * @sideEffect Spawns `bash`.
 */
const decide = (...args: readonly string[]): { readonly status: number; readonly verdict: string } => {
    const result = spawnSync('/bin/bash', [SCRIPT, 'decide', ...args], { encoding: 'utf8' });

    return { status: result.status ?? -1, verdict: result.stdout.trim() };
};

describe('changedSinceDeploy decide', () => {
    it.each([
        // A first start by hand is the way out: it deploys everything, whatever the count says.
        ['workflow_dispatch', '1', 'before', 'all'],
        ['workflow_dispatch', '1', 'unknown', 'all'],
        ['workflow_dispatch', '1', 'after', 'all'],
        // A run that is older than the last deploy would put old code back.
        ['push', '1', 'before', 'refuse'],
        ['push', '2', 'before', 'refuse'],
        ['workflow_dispatch', '2', 'before', 'refuse'],
        // A repeated run is often not the newest, so without a count it is refused.
        ['push', '2', 'unknown', 'refuse'],
        ['push', '3', 'unrelated', 'refuse'],
        ['workflow_dispatch', '2', 'unknown', 'refuse'],
        ['workflow_dispatch', '2', 'unrelated', 'refuse'],
        ['push', '1', 'unknown', 'all'],
        ['push', '1', 'unrelated', 'all'],
        ['workflow_dispatch', '2', 'after', 'all'],
        ['workflow_dispatch', '2', 'same', 'all'],
        ['push', '1', 'after', 'range'],
        ['push', '2', 'after', 'range'],
        ['push', '1', 'same', 'range'],
        ['push', '2', 'same', 'range'],
    ])('%s, attempt %s, %s: %s', (event, attempt, relation, verdict) => {
        expect(decide(event, attempt, relation)).toEqual({ status: 0, verdict });
    });

    it.each([
        ['pull_request', '1', 'after'],
        ['push', '1', 'ahead'],
        ['push', '0', 'after'],
        ['push', '', 'after'],
        // A value it does not know is an error even where another value already decides.
        ['workflow_dispatch', '1', 'ahead'],
    ])('refuses to decide on %j %j %j, and prints no verdict', (event, attempt, relation) => {
        expect(decide(event, attempt, relation)).toEqual({ status: 2, verdict: '' });
    });
});

describe('prod-deploy.yml — the step that counts from the last green deploy', () => {
    const { jobs } = workflow();
    const steps = jobs['deploy'].steps ?? [];
    const changes = steps.findIndex((step) => step.id === 'changes');

    it('runs the script, with a token, over the whole history', () => {
        const checkout = steps.find((step) => step.uses?.startsWith('actions/checkout@') === true);

        expect(steps[changes]?.run).toBe('bash .github/scripts/changedSinceDeploy.sh evaluate');
        expect(steps[changes]?.env?.['GH_TOKEN']).toBe('${{ github.token }}');
        expect(checkout?.with?.['fetch-depth']).toBe(0);
    });

    it('stands before the first step that signs in to Amazon, so a refusal touches nothing', () => {
        const signIn = steps.findIndex((step) => step.uses === './.github/actions/awsAuth');

        expect(changes).toBeGreaterThan(-1);
        expect(signIn).toBeGreaterThan(changes);
    });

    it('may read the runs in the deploy job and nowhere else', () => {
        const readers = Object.entries(jobs).filter(([, job]) => job.permissions?.['actions'] !== undefined);

        expect(readers.map(([name, job]) => [name, job.permissions?.['actions']])).toEqual([['deploy', 'read']]);
    });

    it('writes an output for every group the flags step reads', () => {
        const read = Object.values(flagsStep().env ?? {}).flatMap((value) => [
            ...String(value).matchAll(/steps\.changes\.outputs\.(\w+)/gu),
        ]);
        const map = JSON.parse(String(steps[changes]?.env?.['FILTERS'])) as Record<string, unknown>;

        const byName = (left: string, right: string): number => left.localeCompare(right);

        expect(read.map((match) => match[1] ?? '').sort(byName)).toEqual(Object.keys(map).sort(byName));
    });
});
