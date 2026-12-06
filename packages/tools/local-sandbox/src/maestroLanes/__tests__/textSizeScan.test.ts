/**
 * The guard behind #578: a device's text size is written in exactly two files, the two drivers, and no file names the
 * `booted` device in a `simctl` command. The scan reads string and template text only (a comment that names the
 * command is not a command) and, for shell files, every line that is not a `#` comment.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { globSync } from 'glob';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const WRITER = /content_size|font_scale|simctl\s+ui\b/u;

/** The text a file can run: its string and template literals, or its non-comment lines when it is a shell file. */
function commandText(file: string, source: string): string[] {
    if (file.endsWith('.sh')) {
        // shortcut: a ` #` inside quotes is read as a comment start; upgrade to a shell parser if a real command ever needs one.
        return source
            .split('\n')
            .filter((line) => !/^\s*#/u.test(line))
            .map((line) => line.replace(/\s#.*$/u, ''));
    }

    const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
    const found: string[] = [];

    const visit = (node: ts.Node): void => {
        if (
            ts.isStringLiteralLike(node) ||
            ts.isTemplateHead(node) ||
            ts.isTemplateMiddle(node) ||
            ts.isTemplateTail(node)
        ) {
            found.push(node.text);
        }

        ts.forEachChild(node, visit);
    };

    visit(parsed);

    return found;
}

/** Why a file breaks the rule, or `undefined`. */
export function textSizeViolation(file: string, source: string): string | undefined {
    const pieces = commandText(file, source);

    if (pieces.some((piece) => WRITER.test(piece))) {
        return 'writes or reads a device text size';
    }

    const simctlOnBooted =
        pieces.some((piece) => /simctl\b.*\bbooted\b/u.test(piece)) ||
        (!file.endsWith('.sh') &&
            pieces.some((piece) => piece === 'simctl') &&
            pieces.some((piece) => piece === 'booted'));

    return simctlOnBooted ? 'names the booted device in a simctl command' : undefined;
}

/** The two drivers, and the tests that assert their commands: named, so a new test file is not exempt by accident. */
/** Whether a TypeScript file asserts a value to be a `GuardedTarget`, which would mint a proof the guard never gave. */
export function castsGuardedTarget(file: string, source: string): boolean {
    const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
    let found = false;

    const visit = (node: ts.Node): void => {
        if (
            (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) &&
            ts.isTypeReferenceNode(node.type) &&
            node.type.typeName.getText(parsed) === 'GuardedTarget'
        ) {
            found = true;
        }

        ts.forEachChild(node, visit);
    };

    visit(parsed);

    return found;
}

const ALLOWED = new Set([
    'src/maestroLanes/iosTextSize.ts',
    'src/maestroLanes/androidTextSize.ts',
    'src/maestroLanes/__tests__/textSizeDrivers.test.ts',
    'src/maestroLanes/__tests__/androidAdapter.test.ts',
    'src/maestroLanes/__tests__/textSizeScan.test.ts',
]);

describe('the text-size source scan', () => {
    it('flags a misplaced simctl ui line, a font_scale write and a simctl on booted (the scan can fail)', () => {
        expect(textSizeViolation('x.ts', "run('xcrun', 'simctl', 'ui', udid, 'content_size');")).toBeDefined();
        expect(
            textSizeViolation('x.ts', "adb('shell', 'settings', 'put', 'system', 'font_scale', '2.0');"),
        ).toBeDefined();
        expect(textSizeViolation('x.ts', "run('xcrun', 'simctl', 'status_bar', 'booted');")).toBeDefined();
        expect(textSizeViolation('x.sh', 'xcrun simctl ui booted content_size large')).toBeDefined();
        expect(textSizeViolation('x.sh', 'xcrun simctl shutdown booted')).toBeDefined();
        expect(textSizeViolation('x.ts', "run('xcrun simctl shutdown booted');")).toBeDefined();
    });

    it('ignores a comment that names the command', () => {
        expect(textSizeViolation('x.ts', "// simctl ui content_size\nconst a = 'b';")).toBeUndefined();
        expect(textSizeViolation('x.sh', '# xcrun simctl ui booted content_size')).toBeUndefined();
    });

    it('finds no violation in local-sandbox source, bin and tests outside the two drivers and the named tests', () => {
        const root = path.join(import.meta.dirname, '../../..');
        const files = globSync(['src/**/*.ts', 'bin/**/*.{ts,sh}', 'tests/**/*.ts'], {
            cwd: root,
            ignore: [],
        });
        const offenders = files
            .filter((file) => !ALLOWED.has(file))
            .map((file) => [file, textSizeViolation(file, readFileSync(path.join(root, file), 'utf8'))] as const)
            .filter(([, why]) => why !== undefined);

        expect(offenders).toEqual([]);
    });

    it('flags an assertion to GuardedTarget, and finds none outside the guard (the brand is a convention, not a wall)', () => {
        expect(castsGuardedTarget('x.ts', "const t = { platform: 'ios', id: 'u' } as GuardedTarget;")).toBe(true);
        expect(castsGuardedTarget('x.ts', "const t = <GuardedTarget>{ id: 'u' };")).toBe(true);
        expect(castsGuardedTarget('x.ts', 'const t: GuardedTarget = made();')).toBe(false);

        const root = path.join(import.meta.dirname, '../../..');
        const offenders = globSync(['src/**/*.ts', 'bin/**/*.ts', 'tests/**/*.ts'], { cwd: root }).filter(
            (file) =>
                file !== 'src/maestroLanes/textSizeGuard.ts' &&
                castsGuardedTarget(file, readFileSync(path.join(root, file), 'utf8')),
        );

        expect(offenders).toEqual([]);
    });
});
