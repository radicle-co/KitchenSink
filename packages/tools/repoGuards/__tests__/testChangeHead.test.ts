/** Which head the test-change record check judges, and how it fails when git or the CI checkout cannot answer. */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';

import {
    git,
    commit,
    repoWith,
    blob,
    line,
    refused,
    tempFolder,
    TEST,
    RECORD,
    TWO,
    ONE,
    removeRepos,
} from './__fixtures__/testChangeRepo.js';
import { repoRoot } from './serviceSources.js';
import { testChangeProblems } from './testChangeRecords.js';

afterEach(() => {
    vi.unstubAllEnvs();
    removeRepos();
});

describe('which head is judged', () => {
    /** `work` loses an assertion and records it; main then edits the same file elsewhere. */
    function diverged(): string {
        const repo = repoWith({ [TEST]: `${TWO}\n\n\n\n\nconst c = 1;\n` });

        commit(repo, { [TEST]: `${ONE}\n\n\n\n\nconst c = 1;\n` });
        commit(repo, { [RECORD]: line(TEST, blob(repo, TEST)) });
        git(repo, 'checkout', '--quiet', 'main');
        commit(repo, { [TEST]: `${TWO}\n\n\n\n\nconst c = 2;\n` });
        git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');

        return repo;
    }

    it('reads the repository it is given when a git hook has set GIT_DIR', () => {
        const repo = diverged();
        git(repo, 'checkout', '--quiet', 'work');
        vi.stubEnv('GIT_DIR', join(tempFolder(), 'elsewhere'));

        expect(testChangeProblems(repo)).toEqual([]);
    });

    it('reads a plain branch at HEAD', () => {
        const repo = diverged();

        git(repo, 'checkout', '--quiet', 'work');

        expect(testChangeProblems(repo)).toEqual([]);
    });

    it('reads CI merge ref (main first, the branch second) at the branch head', () => {
        const repo = diverged();

        git(repo, 'checkout', '--quiet', '-b', 'mergeRef');
        git(repo, 'merge', '--quiet', '--no-ff', '-m', 'm', 'work');

        expect(testChangeProblems(repo)).toEqual([]);
    });

    it('reads a branch that merged main into itself at the merge, not at main', () => {
        const repo = diverged();

        git(repo, 'checkout', '--quiet', 'work');
        git(repo, 'merge', '--quiet', '--no-ff', '-m', 'm', 'main');

        // The merged file is not the blob the record names, so the record is stale; main's own head would be empty.
        expect(testChangeProblems(repo)).toEqual(refused(/: assertions: record blob /u));
    });
});

describe('when git cannot answer', () => {
    it('throws without origin/main', () => {
        const repo = repoWith({ [TEST]: ONE });

        git(repo, 'update-ref', '-d', 'refs/remotes/origin/main');

        expect(() => testChangeProblems(repo)).toThrow(/git fetch origin main/u);
    });

    it('throws in a shallow clone', () => {
        const source = repoWith({ [TEST]: ONE });

        commit(source, {});

        const clone = tempFolder();

        git(clone, 'clone', '--quiet', '--depth', '1', `file://${source}`, '.');

        expect(() => testChangeProblems(clone)).toThrow(/shallow/u);
    });

    it('throws outside a repository', () => {
        const folder = tempFolder();

        expect(() => testChangeProblems(folder)).toThrow();
    });
});

describe('this repository', () => {
    it('gives the guards shard the whole history in CI', () => {
        const workflow = parse(readFileSync(join(repoRoot, '.github/workflows/_ci.yml'), 'utf8')) as {
            jobs: Record<string, { steps?: { with?: Record<string, unknown> }[] }>;
        };
        const depths = Object.values(workflow.jobs).flatMap((job) =>
            (job.steps ?? []).map((step) => step.with?.['fetch-depth']),
        );

        expect(depths).toContain("${{ matrix.group == 'guards' && '0' || '1' }}");
    });

    it('has a record for every test change since origin/main', () => {
        expect(testChangeProblems(repoRoot)).toEqual([]);
    });
});
