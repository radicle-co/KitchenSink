// @vitest-environment jsdom
/**
 * The public web header (003A-DATASOURCES2): the logo with the name, then "Sign in" and "Create account". Both account
 * links bring the reader back to the page they came from, and the logo leads to the front door.
 */
import { LocaleProvider } from '@commise/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/basePath', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/basePath')>()),
    withBasePath: (path: string) => path,
}));

const { PublicPageHeader } = await import('../PublicPageHeader');

afterEach(cleanup);

describe('PublicPageHeader', () => {
    it('has the name, then Sign in and Create account, which return to the page', () => {
        render(
            <LocaleProvider locale="en-US">
                <PublicPageHeader returnPath="/en-US/legal/sources" />
            </LocaleProvider>,
        );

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
});
