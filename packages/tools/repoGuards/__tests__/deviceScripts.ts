/**
 * The texts of the door, the runner and the local stack, which may name a workflow they start.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { isTestFile } from '@kitchensink/e2e-plan/impactPolicy';

import { withoutComments } from './sourceComments.js';

const repo = resolve(import.meta.dirname, '../../../..');

/** The policy is left out: a list that found itself could never go stale. */
const SCRIPT_ROOTS = [
    'packages/tools/local-sandbox',
    'packages/tools/e2ePlan/bin',
    'packages/tools/e2ePlan/src',
    'packages/apps/commise/mobile/tests/e2e',
    'infra',
];

/**
 * @sideEffect Spawns `git ls-files` and reads the files it lists.
 * @returns Each script's text, comments removed.
 */
export function deviceScripts(): readonly string[] {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- git is found on PATH; it is the developer's own
    return execFileSync('git', ['ls-files', '-z', '--', ...SCRIPT_ROOTS], { cwd: repo, encoding: 'utf8' })
        .split('\0')
        .filter((file) => file !== '' && !isTestFile(file) && !file.endsWith('.md'))
        .filter((file) => file !== 'packages/tools/e2ePlan/src/impactPolicy.ts')
        .map((file) => withoutComments(file, readFileSync(join(repo, file), 'utf8')));
}
