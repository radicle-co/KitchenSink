/**
 * The test-change record check (`docs/CODING_STANDARDS.md` section 7.1b): a change that deletes, skips, loosens or
 * narrows a test needs a record, added by the same change, whose blob equals the file's blob at the judged head.
 *
 * Limits: it cannot prove who wrote a record or that it is honest (GATE and the reviewer's approval do that), and it
 * does not see a weaker assertion at the same count. Section 7.1b lists the forms of skip it does not see.
 */

import { execFileSync } from 'node:child_process';

import { parseRecordFile, RECORD_SHAPE } from './testChangeRecord.js';

const MAIN = 'origin/main';
const RECORDS = 'docs/quality/testChanges';
/**
 * Where a change to a file is a change to a test. Wider than `serviceSources.isTestFile`, which picks the files a guard
 * reads: a helper under `tests/` or a Maestro flow can weaken a test without being one, and Python has tests too.
 */
const CHANGE_TEST_PATHS: readonly RegExp[] = [
    /\.(test|spec)\.[cm]?[jt]sx?$/u,
    /(^|\/)(__tests__|tests?|\.maestro)\//u,
    /(^|\/)test_[^/]+\.py$/u,
    /_test\.py$/u,
];
const isTest = (path: string): boolean => CHANGE_TEST_PATHS.some((pattern) => pattern.test(path));
/** The tables that say which screens a spec or a flow reaches; a row that loses one runs the test less often. */
export const ROW_TABLES: ReadonlySet<string> = new Set([
    'packages/apps/commise/mobile/tests/e2e/maestroFlowScreens.tsv',
    'packages/apps/commise/web/tests/e2e/specScreens.tsv',
]);
const NARROWINGS = 'packages/apps/commise/mobile/tests/e2e/narrowings.json';
/** Each way to skip or narrow a test: vitest and Playwright, the `x` aliases, and Python's two. */
const SKIPS: readonly RegExp[] = [
    /\b(it|test|describe)(\.\w+)*\.(skip|todo|skipIf|runIf|only|fails|fixme)\b/u,
    /\bx(it|describe|test)\(/u,
    /pytest\.mark\.(skip|xfail)|unittest\.skip/u,
];
const isSkip = (line: string): boolean => SKIPS.some((pattern) => pattern.test(line));
const ASSERTION = /\bexpect\(|\bassert\w*/gu;
const COMMENT_LINE = /^[+-]\s*(\/\/|#|\*|\/\*)/u;
/** Whatever this machine's git config says, a diff reads the same. */
const PLAIN_DIFF = ['diff', '--no-color', '--no-ext-diff', '--no-textconv'] as const;

/** One changed path: its status letter, its old path, and its new path (the same unless renamed). */
interface Changed {
    readonly status: string;
    readonly from: string;
    readonly to: string;
}

/** One way a change weakens a test, and the path a record must name. */
interface Weakening {
    readonly path: string;
    readonly kind: 'narrowing' | 'deleted' | 'skip' | 'assertions';
    readonly detail?: string;
}

type Git = (args: readonly string[]) => string;

/** @sideEffect Runs git in `repo`; throws when git fails, so no unreadable answer passes. */
function gitIn(repo: string): Git {
    return (args) =>
        // Renames, and never copies, whatever the machine says: a copy's diff would repeat its source's lines.
        // eslint-disable-next-line sonarjs/no-os-command-from-path -- git is found on PATH in a developer shell and in CI
        execFileSync('git', ['-c', 'diff.renames=true', ...args], {
            cwd: repo,
            encoding: 'utf8',
            maxBuffer: 1 << 26,
            // A git hook's own variables would aim these calls at its repository, not at `repo`.
            env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))),
            stdio: ['ignore', 'pipe', 'pipe'],
        });
}

/**
 * The commit to judge. CI checks out a merge of the branch into main, whose second parent is the head the record was
 * written at; any other checkout, a branch that merged main into itself included, is judged at `HEAD`.
 *
 * @sideEffect Reads git history.
 */
function judgedHead(git: Git): string {
    const parents = git(['rev-list', '--parents', '-n', '1', 'HEAD']).trim().split(' ').slice(1);

    if (parents.length !== 2) {
        return 'HEAD';
    }

    const [first = '', second = ''] = parents;

    // No commit of the first parent is missing from main: it is main, and the second parent is the branch.
    return git(['rev-list', '--count', `${MAIN}..${first}`]).trim() === '0' ? second : 'HEAD';
}

/**
 * The blob of `path` at `rev`, or `absent`.
 *
 * @sideEffect Runs git in the repository.
 */
function blobAt(git: Git, rev: string, path: string): string {
    return git(['ls-tree', rev, '--', path]).split(/\s+/u)[2] ?? 'absent';
}

/**
 * Every path the change touches, with its status.
 *
 * @sideEffect Runs git in the repository.
 */
function changedPaths(git: Git, base: string, head: string): readonly Changed[] {
    const fields = git([...PLAIN_DIFF, '--name-status', '-z', base, head])
        .split('\0')
        .filter((field) => field.length > 0);
    const changed: Changed[] = [];

    for (let at = 0; at < fields.length;) {
        const [code = '', from = '', renamedTo = ''] = fields.slice(at, at + 3);
        const status = code.charAt(0);
        const renamed = status === 'R';

        changed.push({ status, from, to: renamed ? renamedTo : from });
        at += renamed ? 3 : 2;
    }

    return changed;
}

/**
 * The added and removed code lines of one file's diff.
 *
 * @sideEffect Runs git in the repository.
 */
function codeLines(git: Git, base: string, head: string, { from, to }: Changed): readonly string[] {
    const paths = from === to ? [to] : [from, to];
    const patch = git([...PLAIN_DIFF, '-U0', base, head, '--', ...paths]).split('\n');
    const hunk = patch.findIndex((line) => line.startsWith('@@'));

    // Everything before the first hunk is git's header, whose `---` and `+++` lines are not code.
    return hunk < 0 ? [] : patch.slice(hunk).filter((line) => /^[+-]/u.test(line) && !COMMENT_LINE.test(line));
}

/**
 * Each row's screens, by its spec or flow. It refuses what `parseCoverage` (e2ePlan's `coverageTable.ts`) refuses, since
 * a second row for a flow could hide a narrowing. That function is the home to switch to when e2ePlan next changes; an
 * export of its own today would select every device flow.
 *
 * @throws Error on a row that is not one id, a tab and screens, or on a second row for an id.
 */
function rowsOf(table: string): ReadonlyMap<string, ReadonlySet<string>> {
    const rows = new Map<string, ReadonlySet<string>>();

    for (const [index, line] of table.split('\n').entries()) {
        if (line.trim() === '' || line.startsWith('#')) {
            continue;
        }

        const fields = line.split('\t');
        const [id = '', screens = ''] = fields;

        if (id.trim() === '' || fields.length !== 2 || rows.has(id)) {
            throw new Error(`Row table line ${String(index + 1)}: one row per test, as an id, a tab and screens.`);
        }

        rows.set(
            id,
            new Set(
                screens
                    .split(',')
                    .map((screen) => screen.trim())
                    .filter(Boolean),
            ),
        );
    }

    return rows;
}

/** The rows that are gone, or reach fewer screens. `*` reaches every screen. */
function narrowedRows(before: string, after: string): readonly string[] {
    const now = rowsOf(after);

    return [...rowsOf(before)]
        .filter(([id, screens]) => {
            const kept = now.get(id);

            return kept === undefined || (!kept.has('*') && [...screens].some((screen) => !kept.has(screen)));
        })
        .map(([id]) => id);
}

/**
 * The row tables that lose a screen or a row, and any change to the narrowing entries.
 *
 * @sideEffect Runs git in the repository.
 */
function narrowings(git: Git, base: string, head: string, { from, to }: Changed): readonly Weakening[] {
    if (from === NARROWINGS || to === NARROWINGS) {
        return [{ path: NARROWINGS, kind: 'narrowing' }];
    }

    if (!ROW_TABLES.has(from)) {
        return [];
    }

    const contentAt = (rev: string): string =>
        blobAt(git, rev, from) === 'absent' ? '' : git(['show', `${rev}:${from}`]);
    const rows = narrowedRows(contentAt(base), contentAt(head));

    return rows.length > 0 ? [{ path: from, kind: 'narrowing', detail: rows.join(', ') }] : [];
}

/** One changed test file that stays a test: the lines its diff adds and removes. */
interface TestDiff {
    /** Its name at the head. A record must name this one: a rename's old name pins none of the new content. */
    readonly path: string;
    readonly added: readonly string[];
    readonly removed: readonly string[];
}

/**
 * The lines one changed test file gains and loses.
 *
 * @sideEffect Runs git in the repository.
 */
function testDiff(git: Git, base: string, head: string, change: Changed): TestDiff {
    const { to } = change;

    const lines = codeLines(git, base, head, change);

    return {
        path: to,
        added: lines.filter((line) => line.startsWith('+')),
        removed: lines.filter((line) => line.startsWith('-')),
    };
}

/** A deleted test file, or one renamed out of the test paths. */
function isGone({ status, from, to }: Changed): boolean {
    return (status === 'D' || (status === 'R' && !isTest(to))) && isTest(from);
}

const assertions = (lines: readonly string[]): number =>
    lines.reduce((sum, line) => sum + (line.match(ASSERTION)?.length ?? 0), 0);

/**
 * The files that lost assertions, when the change as a whole lost more than it gained. A file with a record leaves the
 * count, so its gains cannot hide another file's loss.
 */
function lostAssertions(diffs: readonly TestDiff[]): readonly Weakening[] {
    const counts = diffs.map((diff) => ({ ...diff, lost: assertions(diff.removed), gained: assertions(diff.added) }));
    const net = counts.reduce((sum, { lost, gained }) => sum + lost - gained, 0);

    return net > 0
        ? counts.filter(({ lost, gained }) => lost > gained).map(({ path }) => ({ path, kind: 'assertions' }))
        : [];
}

/**
 * Every weakening the change makes, whether or not a record covers it.
 *
 * @sideEffect Runs git in the repository.
 */
function weakenings(
    git: Git,
    base: string,
    head: string,
    changed: readonly Changed[],
    covered: (path: string) => boolean,
): readonly Weakening[] {
    const diffs = changed
        .filter(({ status, to }) => status !== 'D' && isTest(to))
        .map((change) => testDiff(git, base, head, change));

    return [
        ...changed.flatMap((change) => narrowings(git, base, head, change)),
        ...changed.filter(isGone).map(({ from }): Weakening => ({ path: from, kind: 'deleted' })),
        ...diffs.filter(({ added }) => added.some(isSkip)).map(({ path }): Weakening => ({ path, kind: 'skip' })),
        ...lostAssertions(diffs.filter(({ path }) => !covered(path))),
    ];
}

/**
 * The blob each recorded path names, from the record files this change adds.
 *
 * @sideEffect Runs git in the repository.
 */
function records(git: Git, head: string, changed: readonly Changed[]): ReadonlyMap<string, readonly string[]> {
    const found = new Map<string, string[]>();
    const added = changed.filter(
        ({ status, to }) => status === 'A' && to.startsWith(`${RECORDS}/`) && to.endsWith('.md'),
    );

    for (const { path, blob } of added.flatMap(({ to }) => parseRecordFile(git(['show', `${head}:${to}`])))) {
        found.set(path, [...(found.get(path) ?? []), blob]);
    }

    return found;
}

/**
 * Every test change since the merge base with `main` that no record covers.
 *
 * @param repo - The repository's root.
 * @returns One line per uncovered change and a last line with the count, or nothing.
 * @sideEffect Reads git history.
 * @throws Error when git fails, the clone is shallow or `main` is missing: the check never passes on what it cannot see.
 */
export function testChangeProblems(repo: string): string[] {
    const git = gitIn(repo);

    if (git(['rev-parse', '--is-shallow-repository']).trim() === 'true') {
        throw new Error('This clone is shallow, so the change cannot be measured: run git fetch --unshallow.');
    }

    try {
        git(['rev-parse', '--verify', '--quiet', MAIN]);
    } catch (cause) {
        throw new Error(`${MAIN} is not in this clone: run git fetch origin main.`, { cause });
    }

    const head = judgedHead(git);
    const base = git(['merge-base', MAIN, head]).trim();
    const changed = changedPaths(git, base, head);
    const recorded = records(git, head, changed);
    const covered = (path: string): boolean => (recorded.get(path) ?? []).includes(blobAt(git, head, path));

    const problems = weakenings(git, base, head, changed, covered).flatMap(({ path, kind, detail }) => {
        if (covered(path)) {
            return [];
        }

        const stale = recorded.get(path)?.[0];
        const why =
            stale === undefined ? 'no record' : `record blob ${stale} is not the head's ${blobAt(git, head, path)}`;
        const rows = detail === undefined ? '' : ` (${detail})`;

        return [`${path}: ${kind}: ${why}${rows}`];
    });

    return problems.length === 0
        ? []
        : [
              ...problems,
              `${String(problems.length)} uncovered test change(s): in a new file under ${RECORDS}/, write ` +
                  `${RECORD_SHAPE}.`,
          ];
}
