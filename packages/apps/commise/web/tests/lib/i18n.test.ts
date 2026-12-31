import { afterEach, describe, expect, it, vi } from 'vitest';

import {
    DEFAULT_ROUTE_LOCALE,
    isRoutableLocale,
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

    it('returns the region locale of an assigned region, and en-001', () => {
        expect(localeFromPathname('/en-GB/profile')).toBe('en-GB');
        expect(localeFromPathname('/en-BR/profile')).toBe('en-BR');
        expect(localeFromPathname('/en-XK/profile')).toBe('en-XK');
        expect(localeFromPathname('/en-001/profile')).toBe('en-001');
    });

    it('returns null for a segment that is no route locale', () => {
        expect(localeFromPathname('/fr/profile')).toBeNull();
        expect(localeFromPathname('/enx/profile')).toBeNull();
        // An old address is not a locale any more: it is redirected, never routed.
        expect(localeFromPathname('/en/profile')).toBeNull();
        expect(localeFromPathname('/EN-US/profile')).toBeNull();
        expect(localeFromPathname('/en-gb/profile')).toBeNull();
        expect(localeFromPathname('/en-UK/profile')).toBeNull();
        expect(localeFromPathname('/en-150/profile')).toBeNull();
        expect(localeFromPathname('/en-ZZ/profile')).toBeNull();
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
    it('takes the first region of Accept-Language, in q-order (R2-KTD5)', () => {
        expect(negotiateLocale('en-US,en;q=0.9')).toBe('en-US');
        expect(negotiateLocale('en-GB,en;q=0.9')).toBe('en-GB');
        expect(negotiateLocale('fr-FR,fr;q=0.9,de;q=0.8')).toBe('en-FR');
        expect(negotiateLocale('en, en-GB;q=0.9')).toBe('en-GB');
        expect(negotiateLocale('zh-Hant-TW')).toBe('en-TW');
        expect(negotiateLocale('es-419, fr-CA;q=0.5')).toBe('en-CA');
    });

    it('serves en-001 for a region a phone offers but ISO has not assigned', () => {
        expect(negotiateLocale('es-IC')).toBe('en-001');
        expect(negotiateLocale('es-IC, fr-FR')).toBe('en-001');
    });

    it('falls back to the route default when no tag names a region', () => {
        expect(negotiateLocale('es-419')).toBe(DEFAULT_ROUTE_LOCALE);
        expect(negotiateLocale('en')).toBe(DEFAULT_ROUTE_LOCALE);
        expect(negotiateLocale(null)).toBe(DEFAULT_ROUTE_LOCALE);
        expect(negotiateLocale('')).toBe(DEFAULT_ROUTE_LOCALE);
        expect(negotiateLocale(';;;,,,q=')).toBe(DEFAULT_ROUTE_LOCALE);
    });
});

/**
 * The pseudo-locale (`en-XA`) is BUILD-GATED: web routes it only in a build made with `COMMISE_PSEUDO_LOCALE=1`
 * (`docs/architecture/uiOverhaulBlueprint.md` Part B, "Pseudo-localisation"), which `next.config.ts` inlines.
 * `packages/tools/repoGuards/__tests__/pseudoLocaleBuildGate.test.ts` holds that no workflow or Vercel configuration
 * sets the flag.
 */
describe('isRoutableLocale', () => {
    it('routes the default, an assigned region, XK and en-001, with the exact case', () => {
        for (const locale of ['en-US', 'en-GB', 'en-BR', 'en-XK', 'en-001']) {
            expect(isRoutableLocale(locale), locale).toBe(true);
        }
    });

    it.each(['en', 'en-gb', 'en-UK', 'en-150', 'en-ZZ', 'en-EU', 'en-AA', 'EN-US', 'fr-FR', 'en-USA', ''])(
        'does not route %s',
        (value) => {
            expect(isRoutableLocale(value)).toBe(false);
        },
    );
});

describe('a build without the pseudo-locale flag (production)', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.resetModules();
    });

    it.each(['', '0', 'true', 'yes'])('does not route /en-XA when the flag is %j', async (flag) => {
        vi.stubEnv('COMMISE_PSEUDO_LOCALE', flag);
        vi.resetModules();
        const web = await import('../../src/lib/i18n');

        expect(web.isRoutableLocale('en-XA')).toBe(false);
        expect(web.localeFromPathname('/en-XA/recipes')).toBeNull();
        expect(web.localeRedirectPath('/en-XA/recipes', 'en-US')).toBe('/en-US/recipes');
        expect(web.localeRedirectPath('/en-xa/recipes', 'en-US')).toBe('/en-US/recipes');
    });
});

describe('a build with COMMISE_PSEUDO_LOCALE=1', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.resetModules();
    });

    it('routes /en-XA, and still negotiates real English browsers to a real region', async () => {
        vi.stubEnv('COMMISE_PSEUDO_LOCALE', '1');
        vi.resetModules();
        const web = await import('../../src/lib/i18n');

        expect(web.isRoutableLocale('en-XA')).toBe(true);
        expect(web.localeFromPathname('/en-XA/recipes')).toBe('en-XA');
        expect(web.negotiateLocale('en-US,en;q=0.9')).toBe('en-US');
        expect(web.negotiateLocale('en-GB')).toBe('en-GB');
        expect(web.negotiateLocale(null)).toBe('en-US');
        expect(web.localeRedirectPath('/en-XA/recipes', 'en-US')).toBeNull();
        expect(web.localeRedirectPath('/en-xa/recipes', 'en-GB')).toBe('/en-XA/recipes');
    });
});

describe('localeRedirectPath', () => {
    it.each([
        ['/en/recipes', '/en-US/recipes'],
        ['/en', '/en-US'],
        ['/en/', '/en-US'],
        ['/EN/recipes', '/en-US/recipes'],
        ['/recipes', '/en-US/recipes'],
        ['/', '/en-US'],
        ['/english/x', '/en-US/english/x'],
        ['/en-USA/x', '/en-US/en-USA/x'],
        ['/en-150/x', '/en-US/en-150/x'],
        ['/en/en/x', '/en-US/en/x'],
        ['/en/recipes/', '/en-US/recipes/'],
        ['/en-XA/recipes', '/en-US/recipes'],
        ['/en-UK/recipes', '/en-US/recipes'],
        ['/en-ZZ/recipes', '/en-US/recipes'],
        ['/en-EU/recipes', '/en-US/recipes'],
        ['/en-AA/recipes', '/en-US/recipes'],
        ['/en-zz/recipes', '/en-US/recipes'],
    ])('sends %s to %s, for a negotiated en-US', (pathname, target) => {
        expect(localeRedirectPath(pathname, 'en-US')).toBe(target);
    });

    it('puts the negotiated region in front of a segment with more than two parts, never folding it (en-gb-x)', () => {
        expect(localeRedirectPath('/en-gb-x/recipes', 'en-FR')).toBe('/en-FR/en-gb-x/recipes');
        expect(localeRedirectPath('/EN-GB-X', 'en-US')).toBe('/en-US/EN-GB-X');
    });

    it('replaces an old English segment with the negotiated region', () => {
        expect(localeRedirectPath('/EN/recipes', 'en-GB')).toBe('/en-GB/recipes');
        expect(localeRedirectPath('/en-UK/recipes', 'en-GB')).toBe('/en-GB/recipes');
        expect(localeRedirectPath('/recipes', 'en-FR')).toBe('/en-FR/recipes');
        expect(localeRedirectPath('/en-150/x', 'en-001')).toBe('/en-001/en-150/x');
    });

    it.each([
        ['/en-gb/recipes', '/en-GB/recipes'],
        ['/EN-GB/recipes', '/en-GB/recipes'],
        ['/en-us/recipes', '/en-US/recipes'],
        ['/EN-US/x', '/en-US/x'],
        ['/EN-001/x', '/en-001/x'],
        ['/en-gb', '/en-GB'],
        ['/en-gb/', '/en-GB'],
        ['/en-xk/x', '/en-XK/x'],
    ])('puts the case of %s right, whatever the negotiated region: %s', (pathname, target) => {
        expect(localeRedirectPath(pathname, 'en-FR')).toBe(target);
    });

    it.each([
        '/en-US',
        '/en-US/recipes',
        '/en-US/',
        '/en-GB',
        '/en-GB/recipes',
        '/en-BR/recipes',
        '/en-XK/x',
        '/en-001/x',
    ])('leaves a routable address alone: %s', (pathname) => {
        expect(localeRedirectPath(pathname, 'en-US')).toBeNull();
    });

    it('never redirects to an address that redirects again', () => {
        for (const accept of ['en-US', 'en-GB', 'es-IC', 'fr-FR']) {
            const locale = negotiateLocale(accept);

            for (const pathname of [
                '/en/recipes',
                '/en',
                '/EN-US/x',
                '/en-gb/x',
                '/recipes',
                '/',
                '/en/en/x',
                '/en-UK/x',
                '/en-150/x',
                '/en-XA/x',
                '/en-zz/x',
            ]) {
                const target = localeRedirectPath(pathname, locale);

                expect(target, pathname).not.toBeNull();
                expect(localeRedirectPath(target as string, locale), `${accept} ${pathname}`).toBeNull();
            }
        }
    });
});
