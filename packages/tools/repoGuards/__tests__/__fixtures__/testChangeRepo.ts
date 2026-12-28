/** Throwaway git repositories and record text for the test-change record check's tests. */

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { expect } from 'vitest';

const TEST = 'pkg/__tests__/a.test.ts';
const OTHER = 'pkg/__tests__/b.test.ts';
const FLOWS = 'packages/apps/commise/mobile/tests/e2e/maestroFlowScreens.tsv';
const SPECS = 'packages/apps/commise/web/tests/e2e/specScreens.tsv';
const NARROWINGS = 'packages/apps/commise/mobile/tests/e2e/narrowings.json';
const RECORD = 'docs/quality/testChanges/20260101fixture.md';
const FLOW = 'packages/apps/commise/mobile/.maestro/recipes/list.yaml';
const SPEC = 'packages/apps/commise/web/tests/e2e/list.spec.ts';
/** Each way to skip or narrow a test, built from parts so this file does not itself read as adding one. */
const SKIPS = [
    ['it', 'skip'],
    ['describe', 'skip'],
    ['test', 'skip'],
    ['it', 'todo'],
    ['it', 'skipIf'],
    ['it', 'only'],
    ['it', 'runIf'],
    ['it', 'fails'],
    ['test', 'fixme'],
    ['test.describe', 'fixme'],
    ['it', 'concurrent', 'skip'],
    ['describe', 'concurrent', 'skip'],
    ['describe', 'concurrent', 'shuffle', 'skip'],
    ['test', 'sequential', 'skip'],
    ['test', 'describe', 'serial', 'only'],
].map((parts) => `${parts.join('.')}(`);
const X_SKIPS = ['it(', 'describe(', 'test('].map((name) => ['x', name].join(''));
/** Python's ways, in the two file names pytest collects. */
const PYTHON_SKIPS = [
    ['pkg/test_a.py', ['@pytest', 'mark', 'skip'].join('.')],
    ['pkg/a_test.py', ['@unittest', 'skip("x")'].join('.')],
    ['pkg/test_b.py', ['@pytest', 'mark', 'xfail'].join('.')],
] as const;

const TWO = 'expect(a).toBe(1);\nexpect(b).toBe(2);\n';
const ONE = 'expect(a).toBe(1);\n';
const ROWS = '# rows\nflowA\tHomeScreen,ListScreen\nflowB\tHomeScreen\n';

const repos: string[] = [];

/** Deletes every repository a test made. Call it from `afterEach`.
 *
 * @sideEffect Removes temporary folders.
 */
function removeRepos(): void {
    for (const repo of repos.splice(0)) {
        rmSync(repo, { recursive: true, force: true });
    }
}

/** This process's environment without git's own variables, which a hook would aim at the real repository. */
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));

function git(repo: string, ...args: readonly string[]): string {
    const identity = ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false'];

    // eslint-disable-next-line sonarjs/no-os-command-from-path -- git is found on PATH in a developer shell and in CI
    return execFileSync('git', [...identity, ...args], { cwd: repo, encoding: 'utf8', env }).trim();
}

/** Writes each file (`null` deletes it) and commits. */
function commit(repo: string, files: Readonly<Record<string, string | null>>): void {
    for (const [path, content] of Object.entries(files)) {
        if (content === null) {
            rmSync(join(repo, path));
        } else {
            mkdirSync(dirname(join(repo, path)), { recursive: true });
            writeFileSync(join(repo, path), content);
        }
    }

    git(repo, 'add', '--all');
    git(repo, 'commit', '--quiet', '--allow-empty', '-m', 'c');
}

/** An empty temporary folder that {@link removeRepos} deletes. */
function tempFolder(): string {
    const folder = mkdtempSync(join(tmpdir(), 'testChange-'));

    repos.push(folder);

    return folder;
}

/** A repository whose `origin/main` holds `files`, checked out on a branch of its own. */
function repoWith(files: Readonly<Record<string, string>>): string {
    const repo = tempFolder();

    git(repo, 'init', '--quiet', '-b', 'main');
    commit(repo, files);
    git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(repo, 'checkout', '--quiet', '-b', 'work');

    return repo;
}

/** The blob of a path at HEAD, as a record writes it. */
function blob(repo: string, path: string): string {
    return git(repo, 'ls-tree', 'HEAD', '--', path).split(/\s+/u)[2] ?? 'absent';
}

const FIELDS = { kind: 'delete', reason: 'r', coverage: 'c', reviewer: 'qse' };

/** One record entry: the line, then its fields. */
function line(path: string, id: string, fields: Readonly<Record<string, string>> = FIELDS): string {
    const rows = Object.entries(fields).map(([name, value]) => `- ${name}: ${value}\n`);

    return `TEST-CHANGE: ${path} blob=${id}\n\n${rows.join('')}\n`;
}

/** A matcher typed as unknown: vitest types it `any`. */
const matching = (pattern: string | RegExp): unknown => expect.stringMatching(pattern);

/** What the check prints: one line per uncovered change, then the count and how to write a record. */
const refused = (...lines: readonly (string | RegExp)[]): unknown[] => [
    ...lines.map(matching),
    matching(`^${String(lines.length)} uncovered test change`),
];

const lost = refused(/: assertions: /u);

export {
    git,
    commit,
    repoWith,
    blob,
    line,
    refused,
    lost,
    removeRepos,
    tempFolder,
    TEST,
    OTHER,
    FLOWS,
    SPECS,
    NARROWINGS,
    FLOW,
    SPEC,
    RECORD,
    FIELDS,
    SKIPS,
    X_SKIPS,
    PYTHON_SKIPS,
    TWO,
    ONE,
    ROWS,
};
