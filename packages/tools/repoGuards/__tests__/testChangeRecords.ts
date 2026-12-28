/**
 * The test-change record check (`docs/CODING_STANDARDS.md` section 7.1b): a change that deletes, skips, loosens or
 * narrows a test needs a record, added by the same change, whose blob equals the file's blob at the judged head.
 *
 * Limits: it cannot prove who wrote a record or that it is honest (GATE and the reviewer's approval do that), and it
 * does not see a weaker assertion at the same count.
 *
 * @pattern Specification — the rule is pure over the diff's facts; git is read only at its edge.
 */

import { execFileSync, spawnSync } from 'node:child_process';

const RECORDS = 'docs/quality/testChanges';
/** Where a test lives: a change to such a path is a change to a test. */
const TEST_PATHS: readonly RegExp[] = [
    /\.(test|spec)\.[cm]?[jt]sx?$/u,
    /(^|\/)(__tests__|tests?|\.maestro)\//u,
    /(^|\/)test_[^/]+\.py$/u,
    /_test\.py$/u,
];
const isTest = (path: string): boolean => TEST_PATHS.some((pattern) => pattern.test(path));
/** The tables that say which screens a spec or a flow reaches; a row that loses one runs the test less often. */
const ROW_TABLES: ReadonlySet<string> = new Set([
    'packages/apps/commise/mobile/tests/e2e/maestroFlowScreens.tsv',
    'packages/apps/commise/web/tests/e2e/specScreens.tsv',
]);
const NARROWINGS = 'packages/apps/commise/mobile/tests/e2e/narrowings.json';
/** Each way to skip or narrow a test: vitest and Playwright, the `x` aliases, and Python's two. */
const SKIPS: readonly RegExp[] = [
    /\b(it|test|describe)\.(skip|todo|skipIf|runIf|only|fails|fixme)\b/u,
    /\bx(it|describe|test)\(/u,
    /pytest\.mark\.(skip|xfail)|unittest\.skip/u,
];
const isSkip = (line: string): boolean => SKIPS.some((pattern) => pattern.test(line));
const ASSERTION = /\bexpect\(|\bassert\w*/gu;
const COMMENT_LINE = /^[+-]\s*(\/\/|#|\*|\/\*)/u;
const RECORD_LINE = /^\s*(?:[-*]\s+)?TEST-CHANGE:\s+`?([^\s`]+)`?\s+blob=([0-9a-f]{40}|absent)\b/u;
const KINDS: ReadonlySet<string> = new Set([
    'delete',
    'skip',
    'loosen',
    'specialCase',
    'assertionEdit',
    'narrowing',
    'removal',
]);
const FIELDS = ['kind', 'reason', 'coverage', 'reviewer'] as const;
/** Whatever this machine's git config says, a diff reads the same. */
const PLAIN_DIFF = ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '-M'] as const;

/** One changed path: its status letter, its old path, and its new path (the same unless renamed). */
interface Changed {
    readonly status: string;
    readonly from: string;
    readonly to: string;
}

/** One way a change weakens a test, and the path a record must name. */
interface Weakening {
    readonly path: string;
    /** A rename's other name, which a record may use too. */
    readonly also?: string;
    readonly kind: string;
    readonly detail?: string;
}

type Git = (args: readonly string[]) => string;

/** @sideEffect Runs git in `repo`; throws when git fails, so no unreadable answer passes. */
function gitIn(repo: string): Git {
    return (args) =>
        // eslint-disable-next-line sonarjs/no-os-command-from-path -- git is found on PATH in a developer shell and in CI
        execFileSync('git', ['-c', 'core.quotepath=off', ...args], {
            cwd: repo,
            encoding: 'utf8',
            maxBuffer: 1 << 26,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
}

/**
 * The commit to judge. CI checks out a merge of the branch into main, whose second parent is the head the record was
 * written at; any other checkout, a branch that merged main into itself included, is judged at `HEAD`.
 *
 * @sideEffect Reads git history.
 */
function judgedHead(repo: string, git: Git, main: string): string {
    const parents = git(['rev-list', '--parents', '-n', '1', 'HEAD']).trim().split(' ').slice(1);

    if (parents.length !== 2) {
        return 'HEAD';
    }

    const [first = '', second = ''] = parents;

    // eslint-disable-next-line sonarjs/no-os-command-from-path -- git is found on PATH in a developer shell and in CI
    const { status } = spawnSync('git', ['merge-base', '--is-ancestor', first, main], { cwd: repo });

    if (status !== 0 && status !== 1) {
        throw new Error(`git could not tell whether ${first} is on ${main}.`);
    }

    return status === 0 ? second : 'HEAD';
}

/** The blob of `path` at `rev`, or `absent`. */
function blobAt(git: Git, rev: string, path: string): string {
    return git(['ls-tree', rev, '--', path]).split(/\s+/u)[2] ?? 'absent';
}

function changedPaths(git: Git, base: string, head: string): readonly Changed[] {
    const fields = git([...PLAIN_DIFF, '--name-status', '-z', base, head])
        .split('\0')
        .filter((field) => field.length > 0);
    const changed: Changed[] = [];

    for (let at = 0; at < fields.length;) {
        const [code = '', from = '', renamedTo = ''] = fields.slice(at, at + 3);
        const status = code.charAt(0);
        const renamed = status === 'R' || status === 'C';

        changed.push({ status, from, to: renamed ? renamedTo : from });
        at += renamed ? 3 : 2;
    }

    return changed;
}

/** The added and removed code lines of one file's diff. */
function codeLines(git: Git, base: string, head: string, { from, to }: Changed): readonly string[] {
    const paths = from === to ? [to] : [from, to];
    const patch = git([...PLAIN_DIFF, '-U0', base, head, '--', ...paths]).split('\n');
    const hunk = patch.findIndex((line) => line.startsWith('@@'));

    // Everything before the first hunk is git's header, whose `---` and `+++` lines are not code.
    return hunk < 0 ? [] : patch.slice(hunk).filter((line) => /^[+-]/u.test(line) && !COMMENT_LINE.test(line));
}

/** Each row's screens, by its spec or flow. */
function rowsOf(table: string): ReadonlyMap<string, ReadonlySet<string>> {
    return new Map(
        table
            .split('\n')
            .filter((line) => line.trim().length > 0 && !line.startsWith('#'))
            .map((line) => {
                const [id = '', screens = ''] = line.split('\t');

                return [id, new Set(screens.split(',').map((screen) => screen.trim()))] as const;
            }),
    );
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

/** The row tables that lose a screen or a row, and any change to the narrowing entries. */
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
    readonly path: string;
    /** The name it had, when the change renames it. */
    readonly also: string | undefined;
    readonly added: readonly string[];
    readonly removed: readonly string[];
}

function testDiff(git: Git, base: string, head: string, change: Changed): TestDiff {
    const { from, to } = change;

    if (blobAt(git, head, to) === 'absent') {
        throw new Error(`The changed test file ${to} cannot be read at ${head}.`);
    }

    const lines = codeLines(git, base, head, change);

    return {
        path: to,
        also: from === to ? undefined : from,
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

/** Every weakening the change makes, whether or not a record covers it. */
function weakenings(
    git: Git,
    base: string,
    head: string,
    covered: (paths: readonly string[]) => boolean,
): readonly Weakening[] {
    const changed = changedPaths(git, base, head);
    const diffs = changed
        .filter(({ status, to }) => status !== 'D' && isTest(to))
        .map((change) => testDiff(git, base, head, change));

    return [
        ...changed.flatMap((change) => narrowings(git, base, head, change)),
        ...changed.filter(isGone).map(({ from }) => ({ path: from, kind: 'deleted' })),
        ...diffs.filter(({ added }) => added.some(isSkip)).map(({ path, also }) => ({ path, also, kind: 'skip' })),
        ...lostAssertions(diffs.filter(({ path, also }) => !covered(also === undefined ? [path] : [path, also]))),
    ];
}

/** Each `name: value` line of one record entry, bulleted or not. */
function fieldsOf(entry: string): ReadonlyMap<string, string> {
    return new Map(
        entry.split('\n').map((line) => {
            const [name = '', ...value] = line
                .trim()
                .replace(/^[-*] /u, '')
                .split(':');

            return [name, value.join(':').trim()] as const;
        }),
    );
}

/**
 * The blob each recorded path names, from the record files this change adds. A line with a missing field, or an unknown
 * kind, is no record.
 */
function records(git: Git, base: string, head: string): ReadonlyMap<string, readonly string[]> {
    const found = new Map<string, string[]>();
    const added = changedPaths(git, base, head).filter(
        ({ status, to }) => status === 'A' && to.startsWith(`${RECORDS}/`) && to.endsWith('.md'),
    );

    for (const { to } of added) {
        const lines = git(['show', `${head}:${to}`]).split('\n');

        for (const [at, line] of lines.entries()) {
            const match = RECORD_LINE.exec(line);

            if (match === null) {
                continue;
            }

            const [, path = '', blob = ''] = match;

            const rest = lines.slice(at + 1);
            const end = rest.findIndex((next) => next.startsWith('#') || next.includes('TEST-CHANGE:'));
            const entry = (end < 0 ? rest : rest.slice(0, end)).join('\n');
            const values = fieldsOf(entry);

            if (FIELDS.every((field) => (values.get(field) ?? '') !== '') && KINDS.has(values.get('kind') ?? '')) {
                found.set(path, [...(found.get(path) ?? []), blob]);
            }
        }
    }

    return found;
}

/**
 * Every test change since the merge base with `main` that no record covers.
 *
 * @param repo - The repository's root.
 * @param main - The reference the change is measured against.
 * @returns One line per uncovered change and a last line with the count, or nothing.
 * @sideEffect Reads git history.
 * @throws Error when git fails, the clone is shallow or `main` is missing: the check never passes on what it cannot see.
 */
export function testChangeProblems(repo: string, main = 'origin/main'): string[] {
    const git = gitIn(repo);

    if (git(['rev-parse', '--is-shallow-repository']).trim() === 'true') {
        throw new Error('This clone is shallow, so the change cannot be measured: run git fetch --unshallow.');
    }

    try {
        git(['rev-parse', '--verify', '--quiet', main]);
    } catch (cause) {
        throw new Error(`${main} is not in this clone: run git fetch origin main.`, { cause });
    }

    const head = judgedHead(repo, git, main);
    const base = git(['merge-base', main, head]).trim();
    const recorded = records(git, base, head);
    const blobsNamed = (paths: readonly string[]) =>
        paths.flatMap((path) => (recorded.get(path) ?? []).map((blob) => ({ path, blob })));
    const covered = (paths: readonly string[]): boolean =>
        blobsNamed(paths).some(({ path, blob }) => blob === blobAt(git, head, path));

    const problems = weakenings(git, base, head, covered).flatMap(({ path, also, kind, detail }) => {
        const paths = also === undefined ? [path] : [path, also];

        if (covered(paths)) {
            return [];
        }

        const stale = blobsNamed(paths).at(0);
        const why =
            stale === undefined
                ? 'no record'
                : `record blob ${stale.blob} is not the head's ${blobAt(git, head, stale.path)}`;
        const rows = detail === undefined ? '' : ` (${detail})`;

        return [`${path}: ${kind}: ${why}${rows}`];
    });

    return problems.length === 0
        ? []
        : [
              ...problems,
              `${String(problems.length)} uncovered test change(s): in a new file under ${RECORDS}/, write ` +
                  '`TEST-CHANGE: <path> blob=<git rev-parse HEAD:path, or absent>` with kind, reason, coverage and ' +
                  'reviewer.',
          ];
}
