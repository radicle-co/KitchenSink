/**
 * The mechanics of a per-file ratchet over a committed JSON baseline, shared by `nativeStylingRatchet` and
 * `themeColourReadsRatchet` (ADR-0080). The rules live here once:
 *
 * - {@link over}: no file above its recorded count, and no unrecorded file with any.
 * - {@link stale}: no file recorded above its true count, so a drop is written down in the same change.
 * - {@link baselineHistory} and {@link raisedAgainst}: the baseline itself only falls. No file's count is ever above
 *   the LOWEST count any version of the baseline in this history recorded for it, the copy on `origin/main` included.
 *   A file absent from a version counts 0 there, so a file the first version did not list can never appear, and a file
 *   that fell to zero can never come back. Comparing with one version only (the first, or main's) let a count that fell
 *   be raised back on a long-lived branch. Nothing depends on one commit staying reachable, so a squash, a rebase or a
 *   deleted branch does not break the rule. A shallow clone, or one without `origin/main`, throws with the command to
 *   fetch, never a silent pass.
 * - One rise is allowed: a RECOUNT. When the current detector finds the higher count in the file as it stood at the
 *   version that holds the lowest count, the detector learned a shape, and no styling was added. That is how a
 *   detector change re-records the code it now sees, with no override to write, review or expire. A recount is
 *   bounded three ways, because CI checks a PR's head and never its intermediate commits, so a version's own source
 *   proves nothing: the path must be LISTED by every version at the lowest count, the count must not exceed what the
 *   detector finds in the file on `origin/main` (a file absent there counts 0), and a path an admission rule does not
 *   admit is read from the whole history. A path the rule DOES admit is gated by the rule's register (ADR-0080
 *   section 5), not by the cap: a new admitted path enters at any count. All of it assumes main takes no merge with
 *   the repoGuards suite red.
 */
import { execFileSync } from 'node:child_process';

import { repoRoot } from './serviceSources.js';

/** The tree the team merged through review and CI: the baseline's last reference, and the cap on a recount. */
const MAIN = 'origin/main';

/** A count per repo-relative file. */
export type FileCounts = Readonly<Record<string, number>>;

/**
 * Every file whose count is above its recorded one, with both counts (an unrecorded file counts as recorded 0). Pure.
 *
 * @param actual - The counts now.
 * @param recorded - The counts recorded.
 */
function risesOf(actual: FileCounts, recorded: FileCounts): readonly (readonly [string, number, number])[] {
    return Object.entries(actual)
        .filter(([file, count]) => count > (recorded[file] ?? 0))
        .map(([file, count]) => [file, count, recorded[file] ?? 0] as const);
}

/**
 * Every file whose count is above its recorded one (an unrecorded file counts as recorded 0). Pure.
 *
 * @param actual - The counts now.
 * @param recorded - The counts recorded.
 * @returns One line per file over.
 */
export function over(actual: FileCounts, recorded: FileCounts): string[] {
    return risesOf(actual, recorded).map(([file, count, before]) => `${file}: ${count} > ${before}`);
}

/**
 * Every recorded file whose count now is below its recorded one. Pure.
 *
 * @param actual - The counts now.
 * @param recorded - The counts recorded.
 * @returns One line per stale entry.
 */
export function stale(actual: FileCounts, recorded: FileCounts): string[] {
    return Object.entries(recorded)
        .filter(([file, count]) => (actual[file] ?? 0) < count)
        .map(([file, count]) => `${file}: recorded ${count}, now ${actual[file] ?? 0}`);
}

function git(args: readonly string[]): string | undefined {
    try {
        return execFileSync('git', args, {
            cwd: repoRoot,
            encoding: 'utf8',
            maxBuffer: 1 << 26,
            stdio: ['ignore', 'pipe', 'ignore'],
        });
    } catch {
        return undefined;
    }
}

/** One committed version of a baseline: the revision it was read at, and what it recorded. */
export interface BaselineVersion<T> {
    readonly revision: string;
    readonly baseline: T;
}

/**
 * Every committed version of a baseline reachable from HEAD, newest first, plus the copy on `origin/main` when it has
 * one. Empty only when no commit in this history holds the baseline, which a ratchet refuses.
 *
 * @param baselinePath - The baseline's repo-relative path.
 * @returns The versions.
 * @sideEffect Reads git history.
 * @throws Error when the clone is shallow or has no `origin/main`, which would make the rule pass on nothing.
 */
export function baselineHistory<T>(baselinePath: string): readonly BaselineVersion<T>[] {
    if (git(['rev-parse', '--is-shallow-repository'])?.trim() === 'true') {
        throw new Error('This clone is shallow, so the baseline history cannot be read: run git fetch --unshallow.');
    }

    if (git(['rev-parse', '--verify', '--quiet', MAIN]) === undefined) {
        throw new Error(
            'origin/main is not in this clone, so the baseline has no reference: run git fetch origin main.',
        );
    }

    // No `--follow`: git's similarity detection reads one baseline JSON as a copy of the other, which would mix two
    // ratchets' counts. So a MOVED baseline starts a new history at its new path; moving one is a reviewed change.
    const revisions = (git(['log', '--format=%H', '--', baselinePath]) ?? '')
        .split('\n')
        .filter((line) => line.length > 0);

    return [...revisions, MAIN].flatMap((revision) => {
        const text = git(['show', `${revision}:${baselinePath}`]);

        return text === undefined ? [] : [{ revision, baseline: JSON.parse(text) as T }];
    });
}

/** The current detector's count for one file, given that file's source. */
export type Recount = (file: string, source: string) => number;

/** One file's source at a git revision, or `undefined` when it did not exist there. */
export type SourceAt = (revision: string, file: string) => string | undefined;

/** {@link SourceAt} over this repository's history. */
export const gitSourceAt: SourceAt = (revision, file) => git(['show', `${revision}:${file}`]);

/**
 * A file's lowest recorded count, the newest version that holds it, and the newest version at that count that does not
 * list the file (a tie between versions must not depend on history order).
 */
interface Lowest {
    readonly count: number;
    readonly revision: string;
    readonly unlisted?: string;
}

/**
 * Each file's lowest count across the versions it is read from (a file absent from a version counts 0 there). Pure.
 */
function lowestCounts<T>(
    historyOf: (file: string) => readonly BaselineVersion<T>[],
    pick: (baseline: T) => FileCounts,
    files: readonly string[],
): ReadonlyMap<string, Lowest> {
    return new Map(
        files.map((file) => {
            const versions = historyOf(file);

            if (versions.length === 0) {
                return [file, NO_BASELINE];
            }

            const count = Math.min(...versions.map(({ baseline }) => pick(baseline)[file] ?? 0));
            const atLowest = versions.filter(({ baseline }) => (pick(baseline)[file] ?? 0) === count);
            const unlisted = atLowest.find(({ baseline }) => !(file in pick(baseline)))?.revision;

            return [file, { count, revision: atLowest[0]?.revision ?? NO_BASELINE.revision, unlisted }];
        }),
    );
}

/** What a file with no committed baseline version reads as. */
const NO_BASELINE: Lowest = { count: 0, revision: 'no committed baseline' };

/**
 * Whether a path no version of the baseline recorded may enter it. A map without one admits no new path.
 */
export type AdmitNewPath = (file: string) => boolean;

/**
 * The history a map's lowest counts are read from. With an admission rule, a path the rule ADMITS is read only from the
 * versions that record it. A merge joins two lanes' histories in one `git log` list, and a version from the other lane
 * lacks the path without the path having fallen out; the rule (ADR-0080's register) is what keeps an unregistered path
 * out, not the history. Every other path, on any map, is read from the whole history, so a path first listed at HEAD
 * still meets the zero of the versions before it. Pure.
 */
function historyReadFor<T>(
    history: readonly BaselineVersion<T>[],
    pick: (baseline: T) => FileCounts,
    admit: AdmitNewPath | undefined,
): (file: string) => readonly BaselineVersion<T>[] {
    return (file) => (admit?.(file) === true ? history.filter(({ baseline }) => file in pick(baseline)) : history);
}

/**
 * Every count a committed baseline raised above the lowest count its history recorded, except a recount. Pure, given
 * `sourceAt`.
 *
 * @param history - The baseline's committed versions, newest first ({@link baselineHistory}).
 * @param pairs - Each committed map, the matching map of a version, and optionally the detector that recounts it.
 * @param sourceAt - Reads a file at a revision. Defaults to git.
 * @returns One line per refused count.
 */
export function raisedAgainst<T>(
    history: readonly BaselineVersion<T>[],
    pairs: readonly (readonly [
        committed: FileCounts,
        pick: (baseline: T) => FileCounts,
        recount?: Recount,
        admit?: AdmitNewPath,
    ])[],
    sourceAt: SourceAt = gitSourceAt,
): string[] {
    return pairs.flatMap(([committed, pick, recount, admit]) => {
        const tracked = Object.keys(committed).filter(
            (file) => admit === undefined || history.some(({ baseline }) => file in pick(baseline)) || !admit(file),
        );
        const lowest = lowestCounts(historyReadFor(history, pick, admit), pick, tracked);
        const recorded = Object.fromEntries([...lowest].map(([file, { count }]) => [file, count]));

        return risesOf(Object.fromEntries(tracked.map((file) => [file, committed[file] ?? 0])), recorded).flatMap(
            ([file, count, before]) => {
                const { revision, unlisted } = lowest.get(file) ?? NO_BASELINE;
                const stem = (at: string): string => `${file}: ${String(count)} > ${String(before)} (lowest at ${at}`;
                const head = stem(revision);

                if (recount === undefined) {
                    return [`${head})`];
                }

                const source = sourceAt(revision, file);

                if (source === undefined) {
                    return [`${head}, where the file did not exist)`];
                }

                // In a tie the source read above is the newest tied version's. If only that version lacks the file,
                // the refusal reads "did not exist" in one history order and "does not list it" in the other.
                if (unlisted !== undefined) {
                    return [`${stem(unlisted)}, where the baseline does not list it: fix the code)`];
                }

                const then = recount(file, source);

                if (count > then) {
                    return [`${head}, where the current detector counts ${String(then)})`];
                }

                const onMain = sourceAt(MAIN, file);
                const held = onMain === undefined ? 0 : recount(file, onMain);

                return count > held ? [`${head}; ${MAIN} holds ${String(held)}: fix the code)`] : [];
            },
        );
    });
}
