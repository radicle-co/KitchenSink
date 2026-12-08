import { afterEach, describe, expect, it, vi } from 'vitest';

import { SUPPORTED_LOCALES } from '@commise/i18n';

import {
    DEFAULT_ROUTE_LOCALE,
    localeFromPathname,
    localeRedirectPath,
    negotiateLocale,
    withLocalePath,
} from '../../src/lib/i18n';

describe('localeFromPathname', () => {
    it('returns the locale when the path is prefixed with a supported locale', () => {
        expect(localeFromPathname('/en-US')).toBe('en-US');
        expect(localeFromPathname('/en-US/profile')).toBe('en-US');
        expect(localeFromPathname('/en-US/sign-in')).toBe('en-US');
    });

    it('returns null for a locale-less path', () => {
        expect(localeFromPathname('/')).toBeNull();
        expect(localeFromPathname('/profile')).toBeNull();
    });

    it('returns null for an unsupported-locale prefix (only shipped locales count)', () => {
        expect(localeFromPathname('/fr/profile')).toBeNull();
        expect(localeFromPathname('/enx/profile')).toBeNull();
        // An old address is not a locale any more: it is redirected, never routed.
        expect(localeFromPathname('/en/profile')).toBeNull();
        expect(localeFromPathname('/EN-US/profile')).toBeNull();
    });
});

describe('withLocalePath', () => {
    it('prefixes a path with the locale', () => {
        expect(withLocalePath('/profile', 'en-US')).toBe('/en-US/profile');
        expect(withLocalePath('/sign-in', 'en-US')).toBe('/en-US/sign-in');
    });

    it('maps the bare root to /{locale} (no trailing slash)', () => {
        expect(withLocalePath('/', 'en-US')).toBe('/en-US');
    });
});

describe('negotiateLocale', () => {
    it('resolves a supported locale from Accept-Language', () => {
        expect(negotiateLocale('en-US,en;q=0.9')).toBe('en-US');
    });

    it('falls back to the default for unsupported languages', () => {
        expect(negotiateLocale('fr-FR,fr;q=0.9,de;q=0.8')).toBe(DEFAULT_ROUTE_LOCALE);
    });

    it('falls back to the default for an absent/empty header', () => {
        expect(negotiateLocale(null)).toBe(DEFAULT_ROUTE_LOCALE);
        expect(negotiateLocale('')).toBe(DEFAULT_ROUTE_LOCALE);
    });

    it('answers en-US for a French or British browser, never the unshipped en', () => {
        expect(negotiateLocale('fr-FR')).toBe('en-US');
        expect(negotiateLocale('en-GB,en;q=0.9')).toBe('en-US');
    });
});

/**
 * The pseudo-locale (`en-XA`) is BUILD-GATED: web routes it only in a build made with `COMMISE_PSEUDO_LOCALE=1`
 * (`docs/architecture/uiOverhaulBlueprint.md` Part B, "Pseudo-localisation"), which `next.config.ts` inlines. The
 * shared `SUPPORTED_LOCALES` is mobile's too and never changes. A production build therefore routes exactly the
 * shipped locales; `packages/tools/repoGuards/__tests__/pseudoLocaleBuildGate.test.ts` holds that no
 * workflow or Vercel configuration sets the flag.
 */
describe('routableLocales', () => {
    it('is the shipped locales alone unless the flag is exactly "1"', async () => {
        const { routableLocales } = await import('../../src/lib/i18n');

        for (const flag of [undefined, '', '0', 'true', 'yes']) {
            expect(routableLocales(flag), String(flag)).toEqual(['en-US']);
        }

        expect(routableLocales('1')).toEqual(['en-US', 'en-XA']);
    });
});

describe('a build without the pseudo-locale flag (production)', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.resetModules();
    });

    it('routes the shipped locales only, so /en-XA is not a locale', async () => {
        vi.stubEnv('COMMISE_PSEUDO_LOCALE', '');
        vi.resetModules();
        const web = await import('../../src/lib/i18n');

        expect(web.ROUTABLE_LOCALES).toEqual(SUPPORTED_LOCALES);
        expect(web.isRoutableLocale('en-XA')).toBe(false);
        expect(web.localeFromPathname('/en-XA/recipes')).toBeNull();
        expect(web.localeRedirectPath('/en-XA/recipes', 'en-US')).toBe('/en-US/recipes');
    });
});

describe('a build with COMMISE_PSEUDO_LOCALE=1', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.resetModules();
    });

    it('routes /en-XA, and still negotiates real English browsers to en-US', async () => {
        vi.stubEnv('COMMISE_PSEUDO_LOCALE', '1');
        vi.resetModules();
        const web = await import('../../src/lib/i18n');

        expect(web.isRoutableLocale('en-XA')).toBe(true);
        expect(web.localeFromPathname('/en-XA/recipes')).toBe('en-XA');
        expect(web.negotiateLocale('en-US,en;q=0.9')).toBe('en-US');
        expect(web.negotiateLocale(null)).toBe('en-US');
        expect(web.localeRedirectPath('/en-XA/recipes', 'en-US')).toBeNull();
    });
});

describe('localeRedirectPath', () => {
    it.each([
        ['/en/recipes', '/en-US/recipes'],
        ['/en', '/en-US'],
        ['/en/', '/en-US'],
        ['/en-GB/recipes', '/en-US/recipes'],
        ['/en-us/recipes', '/en-US/recipes'],
        ['/EN/recipes', '/en-US/recipes'],
        ['/EN-US/x', '/en-US/x'],
        ['/recipes', '/en-US/recipes'],
        ['/', '/en-US'],
        ['/english/x', '/en-US/english/x'],
        ['/en-USA/x', '/en-US/en-USA/x'],
        ['/en/en/x', '/en-US/en/x'],
        ['/en/recipes/', '/en-US/recipes/'],
        ['/en-XA/recipes', '/en-US/recipes'],
    ])('sends %s to %s', (pathname, target) => {
        expect(localeRedirectPath(pathname, 'en-US')).toBe(target);
    });

    it.each(['/en-US', '/en-US/recipes', '/en-US/'])('leaves a routable address alone: %s', (pathname) => {
        expect(localeRedirectPath(pathname, 'en-US')).toBeNull();
    });

    it('never redirects to an address that redirects again', () => {
        for (const pathname of [
            '/en/recipes',
            '/en',
            '/EN-US/x',
            '/recipes',
            '/',
            '/en/en/x',
            '/en-GB/x',
            '/en-XA/x',
        ]) {
            const target = localeRedirectPath(pathname, 'en-US');

            expect(target, pathname).not.toBeNull();
            expect(localeRedirectPath(target as string, 'en-US'), pathname).toBeNull();
        }
    });
});
