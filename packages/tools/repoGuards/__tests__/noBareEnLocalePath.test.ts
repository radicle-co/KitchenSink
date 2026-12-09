/**
 * Repo-wide guard: **no address in the Commise apps starts with the old `/en` locale** (003A U12, T010a, AE8).
 *
 * The apps ship one locale, `en-US` (`DEFAULT_ROUTE_LOCALE` in recipe-core). An address that starts `/en/` is a link that
 * only works because the middleware redirects it once, so source and tests must not emit or expect one. The old
 * address stays in exactly two places, each a listed line in {@link ALLOWED_LINES}: a test that feeds the redirect an
 * OLD link as its input, and a dated record of what production once answered.
 *
 * ## The rule
 *
 * A match is `/en` after any character and before `/`, `?`, `#`, a quote, a backtick or the end of the line, so an
 * address after a host (`https://commise.app/en/recipes`) or a preview basePath (`/pr-9/en/sign-up`) is caught,
 * while `/en-US`, `/english` and `/en-XA` are not. It reads every text file the index tracks under {@link ROOTS},
 * comments included, because a comment that shows an `/en/` address goes stale the day the address moves.
 *
 * ## The two registries
 *
 *   - {@link EXCLUDED_FRAGMENTS}: text that is not an address. `locale-data/en` is the `@formatjs` polyfill's data
 *     path, an import specifier.
 *   - {@link ALLOWED_LINES}: the closed list of exact lines (file plus the line's trimmed text) that may match, each
 *     with its reason. It is NOT a per-file pass: a new `/en` line in a listed file fails, and a listed line that no
 *     longer matches fails, so the list can neither grow nor go stale unnoticed.
 *
 * The scan fails when it is empty or when any root has no file in it, so a guard narrowed to one root is red.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { presentFiles, repoRoot } from './serviceSources.js';

/** The trees the guard reads, repo-relative. */
const ROOTS: readonly string[] = ['packages/apps/commise/', 'packages/tools/designArtifact/src/'];

/** One path prefix per app area, so the scan can prove it reached each. */
const AREAS: readonly string[] = [
    'packages/apps/commise/web/',
    'packages/apps/commise/features/',
    'packages/apps/commise/ui/',
    'packages/apps/commise/mobile/',
    'packages/apps/commise/i18n/',
    'packages/tools/designArtifact/src/',
];

/** The files read: text, by extension. Images, fonts and lockfiles are not addresses. */
const TEXT_FILE = /\.(?:tsx?|jsx?|mjs|cjs|json|ya?ml|md|mdx|html|css|sh)$/u;

/**
 * `/en` as a whole path segment, plain or with its slashes escaped in a regular expression: after any character,
 * before a separator, a quote, a backtick, a regular expression's end anchor or the end.
 */
const BARE_EN = /\\?\/en(?=[/?#'"`$]|\\\/|$)/u;

/** Text that matches {@link BARE_EN} and is not an address. */
const EXCLUDED_FRAGMENTS: readonly string[] = ['locale-data/en'];

/** One line that may carry the old address, and why. */
interface AllowedLine {
    readonly file: string;
    /** The line, trimmed. */
    readonly line: string;
    readonly reason: string;
}

const REDIRECT_INPUT = 'feeds the redirect an OLD address as its input (the unshipped locale the redirect replaces)';
const OWN_SITE = 'checks that our own-site detector still refuses an OLD Commise address a cook may have saved';
const THIRD_PARTY = 'a third-party address (the licence page of an open data source), not a Commise address';
const HISTORY = 'a dated record of what production answered; history, not an address the app emits';

const ALLOWED_LINES: readonly AllowedLine[] = [
    {
        file: 'packages/apps/commise/features/recipes/src/dataSources/__fixtures__/makeDataSource.ts',
        line: "licenceUrl: 'https://opendata.swiss/en/terms-of-use',",
        reason: THIRD_PARTY,
    },
    {
        file: 'packages/apps/commise/features/recipes/src/form/__tests__/sourceErrors.test.ts',
        line: "it('refuses an old Commise link with the /en/ locale as well', () => {",
        reason: OWN_SITE,
    },
    {
        file: 'packages/apps/commise/features/recipes/src/form/__tests__/sourceErrors.test.ts',
        line: "expect(validateRecipeForm(filled('https://commise.app/en/recipes/1'), '').source).toBe('sourceOwnSite');",
        reason: OWN_SITE,
    },
    {
        file: 'packages/apps/commise/features/recipes/src/form/__tests__/sourceLink.test.ts',
        line: "it('refuses an old Commise link with the /en/ locale a cook may still have saved', () => {",
        reason: OWN_SITE,
    },
    {
        file: 'packages/apps/commise/features/recipes/src/form/__tests__/sourceLink.test.ts',
        line: "expect(draftSourceOf(withLink('https://www.commise.app/en/recipes/1'))).toEqual({",
        reason: OWN_SITE,
    },
    {
        file: 'packages/apps/commise/web/tests/__integration__/localeRedirect.integration.test.ts',
        line: "const response = await run('/en/recipes?utm_source=share');",
        reason: REDIRECT_INPUT,
    },
    {
        file: 'packages/apps/commise/web/tests/__integration__/localeRedirect.integration.test.ts',
        line: "expect(locationOf(await run('/en/recipes?a=1&b=x%20y'))).toBe('/en-US/recipes?a=1&b=x%20y');",
        reason: REDIRECT_INPUT,
    },
    {
        file: 'packages/apps/commise/web/tests/__integration__/localeRedirect.integration.test.ts',
        line: "expect(locationOf(await run('/en/recipes'))).toBe('/en-US/recipes');",
        reason: REDIRECT_INPUT,
    },
    {
        file: 'packages/apps/commise/web/tests/__integration__/localeRedirect.integration.test.ts',
        line: "expect(locationOf(await run('/en?utm_source=x'))).toBe('/en-US?utm_source=x');",
        reason: REDIRECT_INPUT,
    },
    {
        file: 'packages/apps/commise/web/tests/__integration__/localeRedirect.integration.test.ts',
        line: 'expect(locationOf(await run(`/en/sign-in/sso-callback${query}`))).toBe(`/en-US/sign-in/sso-callback${query}`);',
        reason: REDIRECT_INPUT,
    },
    {
        file: 'packages/apps/commise/web/tests/__integration__/localeRedirect.integration.test.ts',
        line: "it('sends a signed-out /en/collections/abc to /en-US/collections/abc, the address the sign-in return keeps (AE2)', async () => {",
        reason: REDIRECT_INPUT,
    },
    {
        file: 'packages/apps/commise/web/tests/__integration__/localeRedirect.integration.test.ts',
        line: "const response = await run('/en/collections/abc');",
        reason: REDIRECT_INPUT,
    },
    {
        file: 'packages/apps/commise/web/tests/__integration__/localeRedirect.integration.test.ts',
        line: "const response = await run('/en/recipes?x=1', { basePath: '/pr-9' });",
        reason: REDIRECT_INPUT,
    },
    {
        file: 'packages/apps/commise/web/tests/__integration__/localeRedirect.integration.test.ts',
        line: "const response = await run('/en/recipes?_rsc=abc', { headers: { RSC: '1' } });",
        reason: REDIRECT_INPUT,
    },
    {
        file: 'packages/apps/commise/web/tests/e2e/routeProtection.spec.ts',
        line: '// /en and /en/sign-in?redirect_url=%2Fen and BOTH assertions still passed: `expect.poll` resolves on',
        reason: HISTORY,
    },
    {
        file: 'packages/apps/commise/web/tests/e2e/routeProtection.spec.ts',
        line: 'await page.goto(`${BASE_PATH}/en/collections/${collectionId}`);',
        reason: REDIRECT_INPUT,
    },
    {
        file: 'packages/apps/commise/web/src/lib/__tests__/signInReturn.test.ts',
        line: "['the old /en locale (a sign-in link stored before en-US shipped loses its return once)', '/en/collections'],",
        reason: REDIRECT_INPUT,
    },
    {
        file: 'packages/apps/commise/features/core/src/config/__tests__/stageCoherence.test.ts',
        line: '* handler turned that into an infinite loop between `/en` and `/en/sign-in?redirect_url=%2Fen`.',
        reason: HISTORY,
    },
    {
        file: 'packages/apps/commise/web/src/app/__tests__/appShellRoutes.test.tsx',
        line: '* throws: `/en/collections/cover.png` answered 500, and so did the same shape on every other protected page (a locale',
        reason: HISTORY,
    },
    {
        file: 'packages/apps/commise/web/src/lib/unauthorizedRedirect.ts',
        line: "* 401'd, bounced. `/en` ⇄ `/en/sign-in?redirect_url=%2Fen`, forever, with no error ever surfaced.",
        reason: HISTORY,
    },
    {
        file: 'packages/apps/commise/web/src/lib/unauthorizedRedirect.ts',
        line: '* a slot, because "once per path" cannot be kept in one slot: `/en` bounces, `/en/profile` bounces and',
        reason: HISTORY,
    },
    {
        file: 'packages/apps/commise/web/src/lib/unauthorizedRedirect.ts',
        line: '* overwrites it, `/en` 401s again and is a fresh bounce. Keyed per path so one stuck surface does not disable',
        reason: HISTORY,
    },
    {
        file: 'packages/apps/commise/web/tests/e2e/utils/webServerMode.ts',
        line: '* `/en/recipes` — a correct link that had simply not finished navigating in 5s. Retries hid most of it,',
        reason: HISTORY,
    },
    {
        file: 'packages/apps/commise/web/tests/e2e/utils/navigationTrace.ts',
        line: '* `commise.app/en` bounced forever between `/en` and `/en/sign-in?redirect_url=%2Fen`. Every test passed.',
        reason: HISTORY,
    },
    {
        file: 'packages/apps/commise/web/tests/e2e/utils/navigationTrace.ts',
        line: '* healthy production trace captured on 2026-08-07 was `/en`, `/en`, `/en/sign-in`, `/en/sign-in`, i.e. every',
        reason: HISTORY,
    },
    {
        file: 'packages/apps/commise/web/tests/lib/i18n.test.ts',
        line: "expect(localeFromPathname('/en/profile')).toBeNull();",
        reason: REDIRECT_INPUT,
    },
    {
        file: 'packages/apps/commise/web/tests/lib/i18n.test.ts',
        line: "['/en/recipes', '/en-US/recipes'],",
        reason: REDIRECT_INPUT,
    },
    { file: 'packages/apps/commise/web/tests/lib/i18n.test.ts', line: "['/en', '/en-US'],", reason: REDIRECT_INPUT },
    { file: 'packages/apps/commise/web/tests/lib/i18n.test.ts', line: "['/en/', '/en-US'],", reason: REDIRECT_INPUT },
    {
        file: 'packages/apps/commise/web/tests/lib/i18n.test.ts',
        line: "['/en/en/x', '/en-US/en/x'],",
        reason: REDIRECT_INPUT,
    },
    {
        file: 'packages/apps/commise/web/tests/lib/i18n.test.ts',
        line: "['/en/recipes/', '/en-US/recipes/'],",
        reason: REDIRECT_INPUT,
    },
    { file: 'packages/apps/commise/web/tests/lib/i18n.test.ts', line: "'/en/recipes',", reason: REDIRECT_INPUT },
    { file: 'packages/apps/commise/web/tests/lib/i18n.test.ts', line: "'/en',", reason: REDIRECT_INPUT },
    { file: 'packages/apps/commise/web/tests/lib/i18n.test.ts', line: "'/en/en/x',", reason: REDIRECT_INPUT },
    {
        file: 'packages/apps/commise/web/tests/middleware.test.ts',
        line: "it('redirects an old /en/ address to /en-US/, keeping the path and the query', async () => {",
        reason: REDIRECT_INPUT,
    },
    {
        file: 'packages/apps/commise/web/tests/middleware.test.ts',
        line: "expect((await handler(undefined, makeReq('/en/recipes?utm_source=share'))).location).toBe(",
        reason: REDIRECT_INPUT,
    },
    {
        file: 'packages/apps/commise/web/tests/middleware.test.ts',
        line: "expect((await handler(undefined, makeReq('/en'))).location).toBe('https://app.test/en-US');",
        reason: REDIRECT_INPUT,
    },
    {
        file: 'packages/apps/commise/web/tests/middleware.test.ts',
        line: "expect((await handler(undefined, makeReq('/en/recipes'))).status).toBe(307);",
        reason: REDIRECT_INPUT,
    },
    {
        file: 'packages/apps/commise/web/tests/middleware.test.ts',
        line: "for (const path of ['/en/recipes', '/en', '/recipes', '/EN/x']) {",
        reason: REDIRECT_INPUT,
    },
];

/**
 * Whether a line carries an old-locale address.
 *
 * @param line - One line of text.
 * @returns Whether it matches {@link BARE_EN} once the excluded fragments are removed. Pure.
 */
function carriesBareEn(line: string): boolean {
    const cleaned = EXCLUDED_FRAGMENTS.reduce((text, fragment) => text.split(fragment).join(''), line);

    return BARE_EN.test(cleaned);
}

/** One match found in the tree. */
interface Hit {
    readonly file: string;
    readonly lineNumber: number;
    readonly line: string;
}

/**
 * Every matching line in a text.
 *
 * @param file - The file's repo-relative path.
 * @param text - Its contents.
 * @returns The matching lines, trimmed. Pure.
 */
function hitsIn(file: string, text: string): readonly Hit[] {
    return text
        .split('\n')
        .map((raw, index) => ({ file, lineNumber: index + 1, line: raw.trim() }))
        .filter((hit) => carriesBareEn(hit.line));
}

/**
 * The tracked text files under {@link ROOTS}.
 *
 * @returns Repo-relative paths, sorted.
 * @sideEffect Shells out to git.
 */
function scannedFiles(): readonly string[] {
    return presentFiles(ROOTS)
        .filter((file) => TEXT_FILE.test(file))
        .sort((a, b) => a.localeCompare(b));
}

/**
 * Hits that are not on the allowed list.
 *
 * @param hits - Every hit.
 * @param allowed - The allowed lines.
 * @returns The hits no allowed line covers. Pure.
 */
function unallowed(hits: readonly Hit[], allowed: readonly AllowedLine[]): readonly Hit[] {
    return hits.filter((hit) => !allowed.some((entry) => entry.file === hit.file && entry.line === hit.line));
}

/**
 * Allowed lines that match nothing.
 *
 * @param hits - Every hit.
 * @param allowed - The allowed lines.
 * @returns The stale entries. Pure.
 */
function staleAllowed(hits: readonly Hit[], allowed: readonly AllowedLine[]): readonly AllowedLine[] {
    return allowed.filter((entry) => !hits.some((hit) => hit.file === entry.file && hit.line === entry.line));
}

describe('the matcher', () => {
    it.each([
        'const a = "/en/recipes";',
        'const a = `${origin}/en`;',
        "const a = '/en';",
        'https://commise.app/en/recipes/1',
        '/pr-9/en/sign-up',
        '/en?x=1',
        'see /en#top',
        'go to /en',
        'const re = /\\/en\\/health$/u;',
    ])('flags %s', (line) => {
        expect(carriesBareEn(line)).toBe(true);
    });

    it.each([
        '/en-US/recipes',
        '/english',
        '/en-XA',
        'import "@formatjs/intl-numberformat/locale-data/en";',
        "import 'x/locale-data/en';",
        'const open = "/open/recipes";',
        'const re = /\\/en-US\\/health$/u;',
    ])('does not flag %s', (line) => {
        expect(carriesBareEn(line)).toBe(false);
    });

    it('treats a line that lists an allowed line as a hit only on an exact match, so a new /en line in a listed file fails', () => {
        const listed = [{ file: 'a.ts', line: "go('/en/x');", reason: REDIRECT_INPUT }];
        const hits = hitsIn('a.ts', "go('/en/x');\ngo('/en/y');");

        expect(unallowed(hits, listed).map((hit) => hit.line)).toEqual(["go('/en/y');"]);
    });

    it('reports an allowed line that no longer matches as stale', () => {
        const listed = [{ file: 'a.ts', line: "go('/en/x');", reason: HISTORY }];

        expect(staleAllowed(hitsIn('a.ts', "go('/en-US/x');"), listed)).toEqual(listed);
    });
});

describe('no address in the apps starts with /en', () => {
    const files = scannedFiles();
    const hits = files.flatMap((file) => hitsIn(file, readFileSync(path.join(repoRoot, file), 'utf8')));

    it('reads files from every app area, so a guard narrowed to one root is red', () => {
        expect(files.length).toBeGreaterThan(0);

        for (const area of AREAS) {
            expect(
                files.some((file) => file.startsWith(area)),
                area,
            ).toBe(true);
        }
    });

    it('finds no /en address outside the allowed lines', () => {
        const stray = unallowed(hits, ALLOWED_LINES).map((hit) => `${hit.file}:${String(hit.lineNumber)}: ${hit.line}`);

        expect(stray).toEqual([]);
    });

    it('lists no allowed line that no longer matches', () => {
        expect(staleAllowed(hits, ALLOWED_LINES)).toEqual([]);
    });
});
