import { LocaleProvider } from '@commise/i18n/react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ pathname: '/en-GB/collections' }));

vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));
vi.mock('@/lib/basePath', () => ({ withBasePath: (path: string) => `/pr-9${path}` }));

const { CanonicalLink } = await import('@/components/app/CanonicalLink');

function canonicalHrefs(): string[] {
    return [...document.head.querySelectorAll('link[rel="canonical"]')].map((link) => link.getAttribute('href') ?? '');
}

function renderAt(locale: string, pathname: string) {
    nav.pathname = pathname;
    render(
        <LocaleProvider locale={locale}>
            <CanonicalLink />
        </LocaleProvider>,
    );
}

describe('CanonicalLink', () => {
    afterEach(cleanup);

    it.each([
        ['en-GB', '/en-GB/collections', '/pr-9/en-GB/collections'],
        ['en-BR', '/en-BR/collections', '/pr-9/en-001/collections'],
        ['en-001', '/en-001/collections', '/pr-9/en-001/collections'],
        ['en-XK', '/en-XK/collections', '/pr-9/en-001/collections'],
    ])('at %s %s names exactly one canonical link, %s, with no query', (locale, pathname, href) => {
        renderAt(locale, pathname);

        expect(canonicalHrefs()).toEqual([href]);
    });

    it('renders no link at en-XA outside a pseudo build, where it is no route locale', () => {
        renderAt('en-XA', '/en-XA/collections');

        expect(canonicalHrefs()).toEqual([]);
    });

    it('renders no link with no provider, where the route tag is the catalog default en', () => {
        nav.pathname = '/collections';
        render(<CanonicalLink />);

        expect(canonicalHrefs()).toEqual([]);
    });

    it('renders no link for a catalog-only tag that is no route locale', () => {
        renderAt('es', '/es/collections');

        expect(canonicalHrefs()).toEqual([]);
    });
});
