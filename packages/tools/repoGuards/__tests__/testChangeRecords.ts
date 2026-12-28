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
const TEST_FILE =
    /\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)__tests__\/|(^|\/)tests?\/|(^|\/)test_[^/]+\.py$|_test\.py$|(^|\/)\.maestro\//u;
/** The tables that say which screens a spec or a flow reaches; a row that loses one runs the test less often. */
const ROW_TABLES: ReadonlySet<string> = new Set([
    'packages/apps/commise/mobile/tests/e2e/maestroFlowScreens.tsv',
    'packages/apps/commise/web/tests/e2e/specScreens.tsv',
]);
const NARROWINGS = 'packages/apps/commise/mobile/tests/e2e/narrowings.json';
const SKIP =
    /\b(it|test|describe)\.(skip|todo|skipIf|runIf|only|fails|fixme)\b|\bx(it|describe|test)\(|pytest\.mark\.(skip|xfail)|unittest\.skip/u;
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
    const [, first, second, ...more] = git(['rev-list', '--parents', '-n', '1', 'HEAD']).trim().split(' ');

    if (first === undefined || second === undefined || more.length > 0) {
        return 'HEAD';
    }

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
        const status = (fields[at] as string).charAt(0);
        const from = fields[at + 1] as string;
        const renamed = status === 'R' || status === 'C';

        changed.push({ status, from, to: renamed ? (fields[at + 2] as string) : from });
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

/** Every weakening the change makes, whether or not a record covers it. */
function weakenings(git: Git, base: string, head: string, covered: (paths: readonly string[]) => boolean) {
    const found: Weakening[] = [];
    const counts: { path: string; lost: number; gained: number }[] = [];
    const contentAt = (rev: string, path: string): string =>
        blobAt(git, rev, path) === 'absent' ? '' : git(['show', `${rev}:${path}`]);

    for (const change of changedPaths(git, base, head)) {
        const { status, from, to } = change;
        const gone = status === 'D' || (status === 'R' && !TEST_FILE.test(to));

        if (ROW_TABLES.has(from)) {
            const rows = narrowedRows(contentAt(base, from), contentAt(head, from));

            if (rows.length > 0) {
                found.push({ path: from, kind: 'narrowing', detail: rows.join(', ') });
            }
        }

        if (from === NARROWINGS || to === NARROWINGS) {
            found.push({ path: NARROWINGS, kind: 'narrowing' });
        }

        if (gone) {
            if (TEST_FILE.test(from)) {
                found.push({ path: from, kind: 'deleted' });
            }

            continue;
        }

        if (!TEST_FILE.test(to)) {
            continue;
        }

        if (blobAt(git, head, to) === 'absent') {
            throw new Error(`The changed test file ${to} cannot be read at ${head}.`);
        }

        const lines = codeLines(git, base, head, change);
        const added = lines.filter((line) => line.startsWith('+'));
        const assertions = (some: readonly string[]): number =>
            some.reduce((sum, line) => sum + (line.match(ASSERTION)?.length ?? 0), 0);
        const also = from === to ? undefined : from;

        if (added.some((line) => SKIP.test(line))) {
            found.push({ path: to, also, kind: 'skip' });
        }

        // A file with a record leaves the count, so its losses do not need another file's gains to hide them.
        if (!covered(also === undefined ? [to] : [to, also])) {
            counts.push({
                path: to,
                lost: assertions(lines.filter((line) => line.startsWith('-'))),
                gained: assertions(added),
            });
        }
    }

    const total = (key: 'lost' | 'gained'): number => counts.reduce((sum, count) => sum + count[key], 0);

    if (total('lost') > total('gained')) {
        found.push(
            ...counts.filter(({ lost, gained }) => lost > gained).map(({ path }) => ({ path, kind: 'assertions' })),
        );
    }

    return found;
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
            const [, path, blob] = RECORD_LINE.exec(line) ?? [];

            if (path === undefined || blob === undefined) {
                continue;
            }

            const rest = lines.slice(at + 1);
            const end = rest.findIndex((next) => next.startsWith('#') || next.includes('TEST-CHANGE:'));
            const entry = (end < 0 ? rest : rest.slice(0, end)).join('\n');
            const values = new Map(
                [...entry.matchAll(/^\s*(?:[-*]\s+)?(\w+):[ \t]*(\S.*)$/gmu)].map(
                    ([, name = '', value = '']) => [name, value.trim()] as const,
                ),
            );

            if (FIELDS.every((field) => values.has(field)) && KINDS.has(values.get('kind') as string)) {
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

        const [stale] = blobsNamed(paths);
        const why =
            stale === undefined
                ? 'no record'
                : `record blob ${stale.blob} is not the head's ${blobAt(git, head, stale.path)}`;

        return [`${path}: ${kind}: ${detail === undefined ? why : `${why} (${detail})`}`];
    });

    return problems.length === 0
        ? []
        : [
              ...problems,
              `${problems.length} uncovered test change(s): in a new file under ${RECORDS}/, write ` +
                  '`TEST-CHANGE: <path> blob=<git rev-parse HEAD:path, or absent>` with kind, reason, coverage and ' +
                  'reviewer.',
          ];
}
