/**
 * The route-locale guards (003A U12, T006b; ADR-0107 R2-KTD4 and R2-KTD7). `useLocale()` is the FORMAT tag and
 * `useRouteLocale()` is the ROUTE tag, and both are strings, so only a guard keeps them apart:
 *
 *  1. a file that calls `useLocale()` never builds a path from it (`en-BR` formats as `en-001`, which is not the page);
 *  2. no `Intl` constructor or `toLocale*String` call takes the route tag, the catalog language or a default;
 *  3. no message lookup takes the value of `useLocale()` (`formatTagFor('en-XA')` is `en-US`, which would drop the
 *     pseudo accents: text resolves from the route tag);
 *  4. no `suppressHydrationWarning` hides a formatted value.
 *
 * Each rule is proven against a fixture it must flag and one it must pass, then run over every app module; the scan
 * asserts it read files, so a narrowed discovery fails instead of passing empty.
 *
 * @pattern Fitness Function over the source of every app
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { appSourceModules } from './appSources.js';
import {
    intlTakingNonFormatTag,
    messageLookupsFromFormatTag,
    pathsBuiltFromFormatTag,
    suppressedHydrationWarnings,
    type Finding,
} from './routeLocaleUse.js';
import { repoRoot } from './serviceSources.js';

const modules = appSourceModules();

/** Every finding of one reader over every app module, as `file:line reason`. */
function across(read: (fileName: string, source: string) => readonly Finding[]): readonly string[] {
    return modules.flatMap((file) =>
        read(file, readFileSync(path.join(repoRoot, file), 'utf8')).map((f) => `${file}:${String(f.line)} ${f.reason}`),
    );
}

describe('the scan reads app source', () => {
    it('finds modules in the web app, the features and the i18n package', () => {
        expect(modules.length).toBeGreaterThan(500);
        expect(modules.some((file) => file.startsWith('packages/apps/commise/web/'))).toBe(true);
        expect(modules.some((file) => file.startsWith('packages/apps/commise/features/'))).toBe(true);
        expect(modules.some((file) => file.startsWith('packages/apps/commise/i18n/'))).toBe(true);
    });
});

describe('guard 1: no path is built from useLocale()', () => {
    const flagged = [
        'const l = useLocale(); const p = `/${l}/recipes`;',
        'const l = useLocale(); go(`/${l}`);',
        "const l = useLocale(); const p = '/' + l;",
        'const l = useLocale(); pasteIngredientsHref(l);',
        'const p = `/${useLocale()}/profile`;',
        'const l = useLocale(); const p = `${base}/${l}/x`;',
        'const l = useLocale(); const p = `${origin}/${l}`;',
    ];
    const passed = [
        'const r = useRouteLocale(); const p = `/${r}/recipes`;',
        'const l = useLocale(); const d = new Intl.DateTimeFormat(l).format(x);',
        'const l = useLocale(); const t = `Hello ${l}`;',
        'const l = useLocale(); const t = `${l}: ${n}/${m}`;',
    ];

    it.each(flagged)('flags %s', (source) => {
        expect(pathsBuiltFromFormatTag('f.tsx', source)).toHaveLength(1);
    });

    it.each(passed)('passes %s', (source) => {
        expect(pathsBuiltFromFormatTag('f.tsx', source)).toEqual([]);
    });

    it('holds over every app module', () => {
        expect(across(pathsBuiltFromFormatTag)).toEqual([]);
    });
});

describe('guard 2: a formatter takes the format tag', () => {
    const flagged = [
        'const r = useRouteLocale(); new Intl.DateTimeFormat(r).format(x);',
        'new Intl.NumberFormat(useRouteLocale()).format(x);',
        'new Intl.PluralRules(DEFAULT_LOCALE).select(1);',
        'new Intl.ListFormat(route, {}).format(x);',
        'date.toLocaleDateString(routeLocale);',
        'const r = useRouteLocale(); Intl.DateTimeFormat(r).format(x);',
    ];
    const passed = [
        'const l = useLocale(); new Intl.DateTimeFormat(l).format(x);',
        'new Intl.NumberFormat(formatTagFor(route)).format(x);',
        'new Intl.NumberFormat(locale).format(x);',
        'date.toLocaleDateString(undefined);',
        'Intl.DateTimeFormat(formatTagFor(route)).format(x);',
    ];

    it.each(flagged)('flags %s', (source) => {
        expect(intlTakingNonFormatTag('f.ts', source)).toHaveLength(1);
    });

    it.each(passed)('passes %s', (source) => {
        expect(intlTakingNonFormatTag('f.ts', source)).toEqual([]);
    });

    it('holds over every app module', () => {
        expect(across(intlTakingNonFormatTag)).toEqual([]);
    });
});

describe('guard 3: no message lookup takes the format tag', () => {
    const flagged = [
        'const l = useLocale(); resolveMessages(messages, l);',
        'resolveMessages(messages, useLocale());',
        'const l = useLocale(); getDictionary(l);',
        'const l = useLocale(); servedLocaleOf(messages, l);',
        'const l = useLocale(); quoteLanguageOf(messages, l);',
    ];
    const passed = [
        'const r = useRouteLocale(); resolveMessages(messages, r);',
        'const l = useLocale(); pluralOf(text, 2, l);',
    ];

    it.each(flagged)('flags %s', (source) => {
        expect(messageLookupsFromFormatTag('f.tsx', source)).toHaveLength(1);
    });

    it.each(passed)('passes %s', (source) => {
        expect(messageLookupsFromFormatTag('f.tsx', source)).toEqual([]);
    });

    it('holds over every app module', () => {
        expect(across(messageLookupsFromFormatTag)).toEqual([]);
    });
});

describe('guard 4: no suppressHydrationWarning', () => {
    it('flags the attribute and passes the same text in a comment', () => {
        expect(
            suppressedHydrationWarnings('f.tsx', 'const a = <time suppressHydrationWarning>{d}</time>;'),
        ).toHaveLength(1);
        expect(
            suppressedHydrationWarnings(
                'f.tsx',
                '// suppressHydrationWarning does not work\nconst a = <time>{d}</time>;',
            ),
        ).toEqual([]);
    });

    it('holds over every app module', () => {
        expect(across(suppressedHydrationWarnings)).toEqual([]);
    });
});
