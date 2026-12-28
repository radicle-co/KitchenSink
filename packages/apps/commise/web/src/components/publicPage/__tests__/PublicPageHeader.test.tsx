// @vitest-environment jsdom
/**
 * The public web header (003A-DATASOURCES2): the logo with the name, then "Sign in" and "Create account". Both account
 * links bring the reader back to the page they came from, and the logo leads to the front door.
 */
import { LocaleProvider } from '@commise/i18n/react';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/basePath', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/basePath')>()),
    withBasePath: (path: string) => path,
}));

const { PublicPageHeader } = await import('../PublicPageHeader');

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

const renderHeader = (): ReturnType<typeof render> =>
    render(
        <LocaleProvider locale="en-US">
            <PublicPageHeader returnPath="/en-US/legal/sources" />
        </LocaleProvider>,
    );

describe('PublicPageHeader', () => {
    it('has the name, then Sign in and Create account, which return to the page', () => {
        renderHeader();

        const header = screen.getByRole('banner');
        const links = within(header).getAllByRole('link');
        const returnTo = 'redirect_url=%2Fen-US%2Flegal%2Fsources';

        expect(links.map((link) => link.textContent)).toEqual(['Commise', 'Sign in', 'Create account']);
        expect(links.map((link) => link.getAttribute('href'))).toEqual([
            '/en-US',
            `/en-US/sign-in?${returnTo}`,
            `/en-US/sign-up?${returnTo}`,
        ]);
    });

    it('draws the logo for the eye only: the name beside it names the link', () => {
        renderHeader();

        const home = screen.getByRole('link', { name: 'Commise' });

        expect(home.querySelector('[data-public-logo-mark]')?.getAttribute('aria-hidden')).toBe('true');
    });

    it('stands as three siblings, and says that the page has moved', () => {
        const watched = new Map<Element, (entries: { isIntersecting: boolean }[]) => void>();

        // `next/link` watches its links with the same observer, so the stand-in keeps one callback for each element.
        vi.stubGlobal(
            'IntersectionObserver',
            class {
                constructor(private readonly callback: (entries: { isIntersecting: boolean }[]) => void) {}

                observe(target: Element): void {
                    watched.set(target, this.callback);
                }

                unobserve(): void {}

                disconnect(): void {}
            },
        );
        const { container } = renderHeader();
        const [sentinel, fade, capsule] = [...container.children];

        expect(capsule).toBe(screen.getByRole('banner'));
        expect([sentinel, fade].map((part) => part?.getAttribute('aria-hidden'))).toEqual(['true', 'true']);
        expect(fade?.getAttribute('data-scrolled')).toBe('false');
        expect([fade, capsule].map((part) => part?.getAttribute('data-one-row'))).toEqual(['true', 'true']);

        act(() => {
            watched.get(sentinel as Element)?.([{ isIntersecting: false }]);
        });

        expect(fade?.getAttribute('data-scrolled')).toBe('true');
    });
});
