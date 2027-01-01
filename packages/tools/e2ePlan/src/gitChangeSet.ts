/**
 * The files a change touches: everything between a starting point and the working tree.
 *
 * The starting point is either the merge base with a base branch (so a base branch that moved on is not read as this
 * branch's change) or a tree recorded by the last green run. The working tree is snapshotted as a tree object, so
 * staged, unstaged and untracked files, new directories and both names of a rename all arrive from one diff, and
 * nothing here changes the process working directory.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { isCommit } from './commit.js';
import { changedBetween, snapshotTree } from './worktreeSnapshot.js';

const run = promisify(execFile);

/** How a caller runs git: the planner spawns it, the door hands its own port. */
export interface GitPort {
    readonly exec: (
        file: string,
        args: readonly string[],
    ) => Promise<{ readonly code: number; readonly stdout: string }>;
}

/**
 * The one computation of a merge base, shared by the planner's selection and the door's evidence check, so the two
 * cannot drift.
 *
 * @sideEffect Asks git.
 * @param port - Runs git.
 * @param ref - The base commit or branch.
 * @param head - The head commit or `HEAD`.
 * @returns The merge base commit, or `undefined` when git cannot say.
 */
export async function mergeBaseOf(port: GitPort, ref: string, head: string): Promise<string | undefined> {
    const base = await port.exec('git', ['merge-base', ref, head]);
    const printed = base.stdout.trim();

    return base.code === 0 && isCommit(printed) ? printed : undefined;
}

const gitIn = (repo: string): GitPort => ({
    exec: (file, args) =>
        run(file, [...args], { cwd: repo }).then(
            ({ stdout }) => ({ code: 0, stdout }),
            () => ({ code: 1, stdout: '' }),
        ),
});

export interface ChangeSet {
    /** Repo-relative paths, sorted, each once. */
    readonly files: readonly string[];
    /** The tree of the working tree these files were measured against. A stamp names it. */
    readonly tree: string;
}

export interface MergeBaseChangeSet extends ChangeSet {
    /** The commit the change is measured from. */
    readonly mergeBase: string;
}

/**
 * Lists what changed since a recorded commit or tree.
 *
 * @sideEffect Runs git in `repo` and writes tree objects (see `snapshotTree`).
 * @param repo - The repository root.
 * @param from - A commit or tree hash.
 * @returns The files and the tree they were measured against.
 */
export async function changedSince(repo: string, from: string): Promise<ChangeSet> {
    const tree = await snapshotTree(repo);

    return { files: await changedBetween(repo, from, tree), tree };
}

/**
 * Lists the changed files since the merge base with a base branch.
 *
 * @sideEffect Runs git in `repo` and writes tree objects (see `snapshotTree`).
 * @param repo - The repository root.
 * @param baseRef - The branch or commit to compare against, e.g. `origin/main`.
 * @returns The files, the tree and the merge base.
 * @throws When `baseRef` does not exist or there is no common ancestor.
 */
export async function changedFiles(repo: string, baseRef: string): Promise<MergeBaseChangeSet> {
    const mergeBase = await mergeBaseOf(gitIn(repo), baseRef, 'HEAD');

    if (mergeBase === undefined) {
        throw new Error(`error: cannot find a merge base between HEAD and ${baseRef}`);
    }

    return { ...(await changedSince(repo, mergeBase)), mergeBase };
}
