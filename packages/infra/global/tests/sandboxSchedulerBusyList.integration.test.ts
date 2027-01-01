// @vitest-environment node
/**
 * Integration: which of the sandbox scheduler's LISTS of failures `.github/scripts/sandboxScheduler.sh` reads as "too
 * many requests" and tries again. The answer is built by the function's real {@link SchedulerRunFailedError}, so a
 * change to its text fails here. The loop, and every other form of a busy answer, are proven beside the repo guards.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { repoRoot } from '@kitchensink/repo-guards/serviceSources';

import { SchedulerRunFailedError, type SchedulerSummary } from '../lib/sandbox-scheduler/scheduler.js';

const SCRIPT = path.join(repoRoot, '.github/scripts/sandboxScheduler.sh');

/** The function's answer for a `sync` that failed with these errors, as Lambda reports a thrown error. */
function answer(errors: readonly string[]): string {
    const none = { acted: [], skipped: [] };
    const summary: SchedulerSummary = {
        action: 'sync',
        rds: none,
        ecs: none,
        nat: none,
        rules: none,
        reclaim: none,
        warnings: [],
        errors: [...errors],
    };
    const error = new SchedulerRunFailedError(summary);

    return JSON.stringify({ errorType: error.name, errorMessage: error.message, trace: [] });
}

/** Whether the script, sourced for real, calls this answer busy. */
function isBusy(errors: readonly string[]): boolean {
    const result = spawnSync(
        'bash',
        ['-c', 'source "$1"; sandbox_scheduler_answer_is_busy "$2"', 'bash', SCRIPT, answer(errors)],
        { encoding: 'utf8' },
    );

    expect(result.stderr).toBe('');

    return result.status === 0;
}

describe('sandboxScheduler.sh reads the function’s list of failures', () => {
    it.each<[string, readonly string[]]>([
        ['one busy rule', ['rule enable a: Rate exceeded']],
        ['several, with each text and a full stop', ['rule enable a: Rate exceeded.', 'x: Request limit exceeded.']],
        ['small and capital letters', ['rule disable b: rate EXCEEDED']],
    ])('is busy for %s', (_case, errors) => {
        expect(isBusy(errors)).toBe(true);
    });

    it.each<[string, readonly string[]]>([
        ['a busy rule AND another fault', ['rule enable a: Rate exceeded', 'rule disable b: not authorized']],
        ['a busy text that does not end its part', ['rule enable a: Rate exceeded for a while']],
        ['no failure at all', []],
    ])('is another fault for %s', (_case, errors) => {
        expect(isBusy(errors)).toBe(false);
    });
});
