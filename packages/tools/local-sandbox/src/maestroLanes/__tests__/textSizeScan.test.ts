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

/**
 * A file that holds none of these words cannot break the text-size rule, so it is not parsed. A new word in `WRITER`
 * also goes into this list, with a made-up line that holds only that word.
 */
const TEXT_SIZE_WORDS = ['content_size', 'font_scale', 'simctl'];

function holdsAny(text: string, words: readonly string[]): boolean {
    return words.some((word) => text.includes(word));
}

const parsedSources = new Map<string, ts.SourceFile>();

/**
 * The syntax tree of `source`, parsed once for the three scans. The key is the text, because every made-up line has
 * the same file name.
 *
 * @sideEffect Keeps the tree in `parsedSources`.
 */
function parsedOf(file: string, source: string): ts.SourceFile {
    const parsed = parsedSources.get(source) ?? ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
    parsedSources.set(source, parsed);

    return parsed;
}

type SourceEntry = readonly [file: string, source: string];

let readSources: readonly SourceEntry[] | undefined;

/**
 * Every file of local-sandbox that the scans read, with its text. Read on the first call, so the time counts for a row.
 *
 * @sideEffect Reads the files and keeps them in `readSources`.
 */
function packageFiles(): readonly SourceEntry[] {
    const root = path.join(import.meta.dirname, '../../..');
    readSources ??= globSync(['src/**/*.ts', 'bin/**/*.{ts,sh}', 'tests/**/*.ts'], { cwd: root }).map(
        (file) => [file, readFileSync(path.join(root, file), 'utf8')] as const,
    );

    return readSources;
}

/** The text a file can run: its string and template literals, or its non-comment lines when it is a shell file. */
function commandText(file: string, source: string): string[] {
    if (file.endsWith('.sh')) {
        // shortcut: a ` #` inside quotes is read as a comment start; upgrade to a shell parser if a real command ever needs one.
        return source
            .split('\n')
            .filter((line) => !/^\s*#/u.test(line))
            .map((line) => line.replace(/\s#.*$/u, ''));
    }

    const parsed = parsedOf(file, source);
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
    if (!holdsAny(source, TEXT_SIZE_WORDS)) {
        return undefined;
    }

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

/** Whether a TypeScript file asserts a value to be a `GuardedTarget`, which would mint a proof the guard never gave. */
export function castsGuardedTarget(file: string, source: string): boolean {
    if (!source.includes('GuardedTarget')) {
        return false;
    }

    const parsed = parsedOf(file, source);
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

/** The two drivers, and the tests that assert their commands: named, so a new test file is not exempt by accident. */
const ALLOWED = new Set([
    'src/maestroLanes/iosTextSize.ts',
    'src/maestroLanes/androidTextSize.ts',
    'src/maestroLanes/__tests__/textSizeDrivers.test.ts',
    'src/maestroLanes/__tests__/androidAdapter.test.ts',
    'src/maestroLanes/__tests__/textSizeScan.test.ts',
]);

/**
 * The locale rows (LOCALEDOOR T1, R7a): each names its words and the only files that may hold one. The refused words
 * have no allowed file at all, because the routes they name were tried and do not work: a per-app locale is dropped by
 * `pm clear`, and the `system_locales` setting is ignored by Android 14.
 */
const LOCALE_ROWS: readonly {
    readonly why: string;
    readonly words: readonly string[];
    readonly allowed: ReadonlySet<string>;
}[] = [
    {
        why: 'writes or reads the iOS locale outside iosLocale.ts',
        words: ['AppleLanguages', 'AppleLocale'],
        allowed: new Set(['src/maestroLanes/iosLocale.ts', 'src/maestroLanes/__tests__/localeDrivers.test.ts']),
    },
    {
        why: 'names the Maestro locale helper outside maestroLocaleHelper.ts',
        words: ['dev.mobile.maestro', 'LocaleSettingReceiver', 'CHANGE_CONFIGURATION'],
        allowed: new Set([
            'src/maestroLanes/maestroLocaleHelper.ts',
            'src/maestroLanes/__tests__/maestroLocaleHelper.test.ts',
            'src/maestroLanes/__tests__/localeDrivers.test.ts',
        ]),
    },
    {
        why: 'reads the Android system locale outside androidLocale.ts',
        words: ['persist.sys.locale'],
        allowed: new Set(['src/maestroLanes/androidLocale.ts', 'src/maestroLanes/__tests__/localeDrivers.test.ts']),
    },
    {
        why: 'uses a locale route that does not work (per-app locales are dropped by pm clear, system_locales is ignored)',
        words: ['set-app-locales', 'system_locales'],
        allowed: new Set(),
    },
];

/** Why a file breaks a locale row, or `undefined`. The scan test itself holds the words, so it is exempt. */
function localeViolation(file: string, source: string): string | undefined {
    if (file === 'src/maestroLanes/__tests__/textSizeScan.test.ts') {
        return undefined;
    }

    const rows = LOCALE_ROWS.filter((row) => !row.allowed.has(file) && holdsAny(source, row.words));

    if (rows.length === 0) {
        return undefined;
    }

    const pieces = commandText(file, source);

    return rows.find((row) => pieces.some((piece) => holdsAny(piece, row.words)))?.why;
}

describe('the locale source scan (R7a)', () => {
    it('flags each locale command outside its driver (the scan can fail)', () => {
        expect(localeViolation('x.ts', "run('defaults', 'write', '-g', 'AppleLanguages');")).toBeDefined();
        expect(localeViolation('x.ts', "run('defaults', 'read', '-g', 'AppleLocale');")).toBeDefined();
        expect(
            localeViolation('x.ts', "adb('shell', 'am', 'broadcast', '-a', 'dev.mobile.maestro.locale');"),
        ).toBeDefined();
        expect(
            localeViolation('x.ts', "adb('shell', 'pm', 'grant', h, 'android.permission.CHANGE_CONFIGURATION');"),
        ).toBeDefined();
        expect(
            localeViolation('x.ts', "adb('shell', 'am', 'broadcast', '-n', 'io.x/.LocaleSettingReceiver');"),
        ).toBeDefined();
        expect(localeViolation('x.ts', "adb('shell', 'getprop', 'persist.sys.locale');")).toBeDefined();
        expect(localeViolation('x.sh', 'adb shell cmd locale set-app-locales io.x --locales en-GB')).toBeDefined();
        expect(
            localeViolation('x.ts', "adb('shell', 'settings', 'put', 'system', 'system_locales', 'en-GB');"),
        ).toBeDefined();
    });

    it('refuses the failed routes even in a driver file, and allows the working one only in its own files', () => {
        expect(
            localeViolation('src/maestroLanes/androidLocale.ts', "adb('cmd', 'locale', 'set-app-locales');"),
        ).toBeDefined();
        expect(localeViolation('src/maestroLanes/androidLocale.ts', "getprop('persist.sys.locale');")).toBeUndefined();
        expect(localeViolation('src/maestroLanes/iosLocale.ts', "defaults('AppleLocale');")).toBeUndefined();
        expect(localeViolation('src/maestroLanes/iosLocale.ts', "getprop('persist.sys.locale');")).toBeDefined();
    });

    it('ignores a comment that names the command', () => {
        expect(localeViolation('x.ts', '// persist.sys.locale and AppleLanguages\nconst a = 1;')).toBeUndefined();
    });

    it('finds no locale violation in local-sandbox source, bin and tests', () => {
        const offenders = packageFiles()
            .map(([file, source]) => [file, localeViolation(file, source)] as const)
            .filter(([, why]) => why !== undefined);

        expect(offenders).toEqual([]);
    });
});

describe('the text-size source scan', () => {
    it('flags a misplaced simctl ui line, a font_scale write and a simctl on booted (the scan can fail)', () => {
        expect(textSizeViolation('x.ts', "run('xcrun', 'simctl', 'ui', udid, 'content_size');")).toBeDefined();
        expect(
            textSizeViolation('x.ts', "adb('shell', 'settings', 'put', 'system', 'font_scale', '2.0');"),
        ).toBeDefined();
        expect(textSizeViolation('x.ts', "defaults('write', 'content_size');")).toBeDefined();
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
        const offenders = packageFiles()
            .filter(([file]) => !ALLOWED.has(file))
            .map(([file, source]) => [file, textSizeViolation(file, source)] as const)
            .filter(([, why]) => why !== undefined);

        expect(offenders).toEqual([]);
    });

    it('flags an assertion to GuardedTarget, and finds none outside the guard (the brand is a convention, not a wall)', () => {
        expect(castsGuardedTarget('x.ts', "const t = { platform: 'ios', id: 'u' } as GuardedTarget;")).toBe(true);
        expect(castsGuardedTarget('x.ts', "const t = <GuardedTarget>{ id: 'u' };")).toBe(true);
        expect(castsGuardedTarget('x.ts', 'const t: GuardedTarget = made();')).toBe(false);

        const offenders = packageFiles()
            .filter(
                ([file, source]) =>
                    file.endsWith('.ts') &&
                    file !== 'src/maestroLanes/deviceSettingGuard.ts' &&
                    castsGuardedTarget(file, source),
            )
            .map(([file]) => file);

        expect(offenders).toEqual([]);
    });
});
