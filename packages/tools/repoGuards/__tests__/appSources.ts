/**
 * APP-SOURCE DISCOVERY and string-node reading for the guards over `packages/apps`.
 *
 * ## Why this is a module and not copied into each guard
 *
 * `pressWashLiterals`, `ringOffsetColour` and `typeScaleLiterals` each carried their own "list the app modules" and
 * "visit every string-like node", and `offScaleRadius` a third reading with its own directory walk (which also read
 * `ui/test/stubs`, that the others excluded). They had already drifted (one excluded `/ui/src/tokens/`, one did not; one
 * listed the index, one the tree). A guard that silently stops reading a file passes vacuously forever, so the
 * discovery and the reading are written once, here, beside `serviceSources.ts`, and a guard supplies only its rule.
 * Mechanism lives here; invariants live in the guards.
 *
 * Reading is by the TypeScript PARSER, never a regex over text: a comment that names a forbidden class is not a use, and
 * a URL in a string cannot open a comment that swallows the code after it.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';

import { presentFiles, repoRoot } from './serviceSources.js';

/** The directories and file shapes no app guard reads: tests, fixtures, build output, native projects. */
export const APP_SOURCE_EXCLUDED =
    /(?:(?:^|\/)(?:__tests__|__fixtures__|tests|test|node_modules|dist|\.expo|android|ios|\.next|\.turbo|coverage)\/|\.(?:test|spec)\.tsx?$)/u;

/**
 * The app modules the guards read: TypeScript under `packages/apps/**`, present in the working tree (committed or not,
 * so a file being written is already covered), minus {@link APP_SOURCE_EXCLUDED} and declaration files.
 *
 * @param pathspecs - Git pathspecs to read. Defaults to every app.
 * @param excluded - What to leave out. Defaults to {@link APP_SOURCE_EXCLUDED}.
 * @returns Repo-relative paths, sorted.
 * @sideEffect Shells out to git and stats the working tree.
 */
export function appSourceModules(
    pathspecs: readonly string[] = ['packages/apps'],
    excluded: RegExp = APP_SOURCE_EXCLUDED,
): readonly string[] {
    return presentFiles(pathspecs)
        .filter((file) => /\.tsx?$/u.test(file) && !file.endsWith('.d.ts') && !excluded.test(file))
        .sort();
}

/** One string-like node: its text, where it is, and whether it runs into a template substitution. */
export interface StringLikeText {
    /** The 1-based line of the node. */
    readonly line: number;
    /** The node's text (a template fragment's cooked text). */
    readonly text: string;
    /** `true` for a template head or middle: its last token may be unfinished (`hover:bg-${tone}`). */
    readonly openEnded: boolean;
    /** The node, for a guard that needs its parent or its attribute. */
    readonly node: ts.Node;
}

/**
 * Parse a module.
 *
 * @param fileName - The module's name, which decides whether it is parsed as TSX.
 * @param source - Its text.
 */
export function parseModule(fileName: string, source: string): ts.SourceFile {
    return ts.createSourceFile(
        fileName,
        source,
        ts.ScriptTarget.Latest,
        true,
        /\.tsx$/u.test(fileName) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
}

/**
 * The 1-based line a node starts on, so a guard's finding names the line to change. Pure.
 *
 * @param file - The parsed module.
 * @param node - A node in it.
 */
export function lineOf(file: ts.SourceFile, node: ts.Node): number {
    return file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
}

/**
 * Every string-like node of a module, in source order: string literals, template fragments (head, middle, tail and the
 * no-substitution form) and JSX text. A comment is none of these.
 *
 * @param fileName - The module's name.
 * @param source - Its text.
 * @returns One entry per node.
 */
export function stringLikeTexts(fileName: string, source: string): readonly StringLikeText[] {
    const file = parseModule(fileName, source);
    const found: StringLikeText[] = [];

    const visit = (node: ts.Node): void => {
        const stringLike =
            ts.isStringLiteralLike(node) ||
            ts.isTemplateHead(node) ||
            ts.isTemplateMiddle(node) ||
            ts.isTemplateTail(node) ||
            ts.isJsxText(node);

        if (stringLike) {
            found.push({
                line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
                text: node.text,
                openEnded: ts.isTemplateHead(node) || ts.isTemplateMiddle(node),
                node,
            });
        }

        ts.forEachChild(node, visit);
    };

    visit(file);

    return found;
}

/**
 * The class tokens of one fragment. A fragment that runs into a `${}` drops its unfinished last token (`hover:bg-` is
 * not yet a class), so a guard never judges half a name. Pure.
 *
 * @param text - The fragment.
 * @param openEnded - Whether it runs into a substitution.
 */
export function classTokensOf(text: string, openEnded: boolean): readonly string[] {
    const tokens = text.split(/\s+/u).filter((token) => token !== '');

    return openEnded && !/\s$/u.test(text) ? tokens.slice(0, -1) : tokens;
}

/**
 * A class token split into its variant chain and its utility (`md:focus-visible:ring-2`).
 * A colon inside brackets belongs to the value or the variant, never a split (`[&:hover]:size-11`). Tailwind v4 writes
 * the important marker as a prefix (`!size-11`) or a suffix (`size-11!`); `base` never carries either. A `!` inside a
 * bracketed value (`content-['hi!']`) is part of the value. Pure.
 *
 * @param token - One whitespace-free token.
 */
export function splitToken(token: string): {
    readonly variants: readonly string[];
    readonly base: string;
} {
    const parts = token.split(/:(?![^[]*\])/u);
    const base = (parts.at(-1) ?? '').replace(/^!|!$/gu, '');

    return { variants: parts.slice(0, -1), base };
}

/** The file a relative `.js` specifier names, taking the first suffix that exists. */
function resolveImport(from: string, specifier: string, suffixes: readonly string[], root: string): string {
    const stem = path.posix.join(path.posix.dirname(from), specifier.replace(/\.jsx?$/u, ''));
    const found = suffixes.map((suffix) => `${stem}${suffix}`).find((file) => existsSync(path.join(root, file)));

    if (found === undefined) {
        throw new Error(`${from} imports ${specifier}, which names no file`);
    }

    return found;
}

/**
 * The roots and every module they reach by a relative import or re-export. An aliased import is NOT followed.
 *
 * @param roots - Repo-relative module paths.
 * @param platform - `native` prefers a `.native.ts(x)` leaf, as Metro does.
 * @param root - The directory the paths are relative to.
 * @returns Repo-relative paths, sorted.
 * @sideEffect Reads the working tree.
 */
export function importClosure(
    roots: readonly string[],
    platform: 'web' | 'native' = 'web',
    root: string = repoRoot,
): readonly string[] {
    const suffixes = [...(platform === 'native' ? ['.native.ts', '.native.tsx'] : []), '.ts', '.tsx'];
    const seen = new Set(roots);

    // A Set's iterator also visits what is added while it runs.
    for (const file of seen) {
        const { importedFiles } = ts.preProcessFile(readFileSync(path.join(root, file), 'utf8'));

        for (const { fileName } of importedFiles.filter((imported) => imported.fileName.startsWith('.'))) {
            seen.add(resolveImport(file, fileName, suffixes, root));
        }
    }

    return [...seen].sort((left, right) => left.localeCompare(right));
}
