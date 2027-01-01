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

const SCRIPT = fileURLToPath(new URL('../../../../.github/scripts/changedSinceDeploy.sh', import.meta.url));

/**
 * Run `decide`.
 *
 * @sideEffect Spawns `bash`.
 */
const decide = (...args: readonly string[]): { readonly status: number; readonly verdict: string } => {
    const result = spawnSync('bash', [SCRIPT, 'decide', ...args], { encoding: 'utf8' });

    return { status: result.status ?? -1, verdict: (result.stdout ?? '').trim() };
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
        // Only a repeated run can be old, so a repeated run without a count is refused.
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
