/**
 * Finds the files that name a folder on the planner's nothing-list (SELECT-R9, R12): a change there selects no phone
 * flow, which is safe only while nothing the app, its build, the door or the local stack reads it.
 *
 * Its blind spot: a path built at run time is invisible to it, which is why a tool package's manifest (the stack reads
 * every `package.json`) stays off the list.
 *
 * @pattern Specification — `namesListedPath` is a predicate over one file's text
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { classifyPath, DEVICE_WORKFLOWS } from '@kitchensink/e2e-plan/impactPolicy';
import { NOTHING_FOLDERS, NOTHING_TOOL_PACKAGES } from '@kitchensink/e2e-plan/impactPolicy';
import { readWorkspaces } from '@kitchensink/e2e-plan/workspaces';

import { withoutComments } from './sourceComments.js';

/** Folders the local stack reads that no workspace owns. */
const STACK_FOLDERS = ['infra'];

const SOURCE = /\.(?:[cm]?[jt]sx?|sh|ya?ml|json)$|(?:^|\/)Dockerfile$/u;

const escaped = NOTHING_FOLDERS.map((folder) => folder.replace('.', String.raw`\.`));
const FOLDERS = `(?:${escaped.join('|')})`;
const TOOLS = `(?:${NOTHING_TOOL_PACKAGES.join('|')})`;

/** The npm names of the tool packages on the list, read from their manifests. */
const TOOL_NAMES = readWorkspaces(resolve(import.meta.dirname, '../../../..'))
    .filter((workspace) => NOTHING_TOOL_PACKAGES.some((tool) => workspace.dir === `packages/tools/${tool}`))
    .map((workspace) => workspace.name);

// An empty or short list would make the pattern below match every word, or miss a package.
if (TOOL_NAMES.length !== NOTHING_TOOL_PACKAGES.length) {
    throw new Error(`no manifest for one of ${NOTHING_TOOL_PACKAGES.join(', ')}`);
}

const LISTED_PACKAGE = new RegExp(`^packages/tools/${TOOLS}/`, 'u');

/** A listed folder or tool package, written as a path or a package name and not as prose. */
const LISTED = [
    // A quoted path or bare segment: 'docs/x', '../../docs', join(root, 'tooling').
    String.raw`['"\x60](?:\.{1,2}\/)*${FOLDERS}(?:\/|['"\x60])`,
    String.raw`(?:tools|\.\.)\/${TOOLS}\b`,
    String.raw`(?:${TOOL_NAMES.join('|')})\b`,
];

/** A shell or YAML path: "$ROOT/docs/x", cat specs/x. Unquoted, so it is prose anywhere else. */
const SHELL_PATH = String.raw`(?:\$\{?\w+\}?\/|(?:^|\s|=)(?:\.{1,2}\/)*)${FOLDERS}\/[\w.*-]`;

const SHELL_LIKE = /\.(?:sh|ya?ml)$|(?:^|\/)Dockerfile$/u;

/** A service's test folder, reached by path from anywhere, or by a relative import from the service's own source. */
const SERVICE_TESTS = /services\/[\w-]+\/(?:[\w.-]+\/)*(?:tests|__tests__|__fixtures__)\//u;
const RELATIVE_TESTS = /['"](?:\.{1,2}\/)+(?:[\w.-]+\/)*(?:tests|__tests__|__fixtures__)\//u;

/**
 * @param path - Repo-relative path of the file.
 * @param text - Its content.
 * @returns True when its code (comments removed) names something on the nothing-list.
 */
export function namesListedPath(path: string, text: string): boolean {
    const code = withoutComments(path, text);
    const patterns = SHELL_LIKE.test(path) ? [...LISTED, SHELL_PATH] : LISTED;

    return (
        patterns.some((pattern) => new RegExp(pattern, 'mu').test(code)) ||
        SERVICE_TESTS.test(code) ||
        (path.startsWith('packages/services/') && RELATIVE_TESTS.test(code))
    );
}

/**
 * Every tracked source file, of every workspace, the stack's folders and the device workflows, that names something on the list. Files the
 * planner already selects nothing for are not readers: nothing they read reaches a flow. Neither is the policy itself.
 *
 * @sideEffect Runs git and reads the files.
 * @param repo - The repository root.
 * @returns Repo-relative paths, sorted.
 */
export function nothingListReaders(repo: string): readonly string[] {
    const roots = [
        ...readWorkspaces(repo).map((workspace) => workspace.dir),
        ...STACK_FOLDERS,
        ...DEVICE_WORKFLOWS,
    ].filter((path) => existsSync(join(repo, path)));

    return (
        // eslint-disable-next-line sonarjs/no-os-command-from-path -- git is found on PATH; it is the developer's own
        execFileSync('git', ['ls-files', '-z', '--', ...roots], {
            cwd: repo,
            encoding: 'utf8',
            maxBuffer: 64 * 1024 * 1024,
        })
            .split('\0')
            .filter((file) => SOURCE.test(file) && classifyPath(file, 'mobile')?.kind !== 'irrelevant')
            .filter((file) => file !== 'packages/tools/e2ePlan/src/impactPolicy.ts')
            // A listed tool package's own manifest names itself, which is not a reader.
            .filter((file) => !LISTED_PACKAGE.test(file))
            .filter((file) => namesListedPath(file, readFileSync(join(repo, file), 'utf8')))
            .sort((a, b) => a.localeCompare(b))
    );
}
