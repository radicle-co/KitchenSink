// @vitest-environment node
/**
 * Repo-wide guard (SELECT-R3 and R6): no list of known failures exists in the planner, the door or the runner, in code
 * or in data. A failure counts as main's only by the pairing check against a base run, never because it is listed.
 *
 * It reads names, so a list under an unrelated name gets past it. The behaviour is held by the door's own tests.
 *
 * @pattern Specification — a pure predicate over one file's path and text
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { repoRoot } from './serviceSources.js';

/** Where a run is selected, started and judged. */
const JUDGING = [
    'packages/tools/e2ePlan/src',
    'packages/tools/e2ePlan/bin',
    'packages/tools/local-sandbox/src/maestroLanes',
    'packages/tools/local-sandbox/bin',
    'packages/apps/commise/mobile/tests/e2e',
];

const LIST_NAMES = [
    /(?<!un)known[-_ ]?(main[-_ ]?)?fail/iu,
    /(expected|allowed)[-_ ]?fail/iu,
    /fail(ure|ing)?[-_ ]?allow[-_ ]?list/iu,
    /quarantin/iu,
];

/** Whether a file's path or text names a list of failures to be let through. Pure. */
function namesFailureList(path: string, text: string): boolean {
    return LIST_NAMES.some((name) => name.test(`${path}\n${text}`));
}

const judgingFiles = (): readonly string[] =>
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- git is the developer's own, from PATH, as in every guard
    execFileSync('git', ['ls-files', '-z', '--', ...JUDGING], { cwd: repoRoot, encoding: 'utf8' })
        .split('\0')
        .filter((file) => file !== '' && !file.includes('__tests__') && existsSync(join(repoRoot, file)));

describe('namesFailureList — the detector', () => {
    it.each([
        ['an identifier', 'a.ts', 'const knownFailures = new Set<string>();', true],
        ['a longer identifier', 'a.ts', 'const mainKnownFailures = [];', true],
        ['a constant', 'a.sh', 'EXPECTED_FAILURES="recipes/delete"', true],
        ['a file name', 'tests/e2e/knownMainFailures.tsv', 'recipes/delete\n', true],
        ['a data key', 'door.json', '{ "allowedFailures": ["recipes/delete"] }', true],
        ['an allowlist of failing flows', 'a.ts', 'readFailureAllowlist()', true],
        ['a quarantine', 'flows.tsv', 'quarantine\trecipes/delete\n', true],
        ['an unknown failure', 'a.ts', 'recorded as an unknown failure, which never pairs', false],
        ['an allowlist of something else', 'a.ts', 'an allowlist of stages', false],
    ] as const)('%s', (_label, path, text, expected) => {
        expect(namesFailureList(path, text)).toBe(expected);
    });
});

describe('the planner, the door and the runner hold no list of known failures', () => {
    it('finds none', () => {
        const offenders = judgingFiles().filter((file) =>
            namesFailureList(file, readFileSync(join(repoRoot, file), 'utf8')),
        );

        expect(offenders, 'a failure blocks, or pairs with a base run: it is never listed (SELECT-R3)').toEqual([]);
    });

    it('reads every folder it names', () => {
        const files = judgingFiles();

        expect(JUDGING.filter((folder) => !files.some((file) => file.startsWith(`${folder}/`)))).toEqual([]);
    });
});
