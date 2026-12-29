// @vitest-environment jsdom
/**
 * What `/legal/sources` draws (003A-DATASOURCES2): the cook's page inside the shell for a session, the public page
 * without one, chosen in one place from the live session. The rows drive what `page.tsx` returns, twice in ONE root, as
 * `router.refresh()` does; the sign-in library's provider is a pass-through double.
 *
 * Focus (F1 to F4): when the frame changes while the page is open, focus that would be lost goes to the new title, and
 * focus that is not lost stays where it is.
 */
import { LocaleProvider } from '@commise/i18n/react';
import { createAppQueryClient } from '@commise/query';
import { FoodServiceClient, type DataSourceView } from '@kitchensink/food-service-client';
import { FoodServiceProvider } from '@kitchensink/food-service-client/hooks';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => {
    const listeners = new Set<() => void>();
    const state = { isSignedIn: true };
    /** `realProfileClient`: whether the shell reads the profile with web's own client factory. */
    const options = { realProfileClient: false };

    return {
        state,
        options,
        subscribe: (listener: () => void) => {
            listeners.add(listener);

            return () => listeners.delete(listener);
        },
        set: (isSignedIn: boolean) => {
            state.isSignedIn = isSignedIn;
            listeners.forEach((listener) => {
                listener();
            });
        },
    };
});

vi.mock('@clerk/nextjs', () => ({
    ClerkProvider: ({ children }: { readonly children: ReactNode }) => children,
    useAuth: () => ({
        isSignedIn: useSyncExternalStore(session.subscribe, () => session.state.isSignedIn),
        userId: null,
        getToken: () => Promise.resolve(null),
    }),
    useClerk: () => ({}),
}));
vi.mock('@clerk/nextjs/server', () => ({ auth: vi.fn() }));
vi.mock('next/navigation', async (importOriginal) => ({
    ...(await importOriginal<typeof import('next/navigation')>()),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
    usePathname: () => '/en-US/legal/sources',
}));
vi.mock('@/lib/identityServiceClient', async (importOriginal) => {
    const real = await importOriginal<typeof import('@/lib/identityServiceClient')>();

    return {
        createProfileServiceClient: (token: Parameters<typeof real.createProfileServiceClient>[0]) =>
            session.options.realProfileClient
                ? real.createProfileServiceClient(token)
                : { getMe: () => new Promise(() => undefined) },
    };
});
const navigateTo = vi.hoisted(() => vi.fn());
vi.mock('@/lib/navigation', () => ({ navigateTo }));
vi.mock('@/hooks/useUserSettings', () => ({ useUserSettings: () => ({ data: { searchShortcut: true } }) }));

const { default: page } = await import('../page');

const SOURCE: DataSourceView = {
    id: 'usda',
    shortName: 'USDA',
    name: 'FoodData Central',
    publisher: 'U.S. Department of Agriculture',
    edition: 'SR Legacy 2018-04',
    licenceName: 'CC0 1.0 Universal',
    licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    attribution: 'U.S. Department of Agriculture. FoodData Central.',
    attributionLanguage: 'en',
    homepage: 'https://fdc.nal.usda.gov/',
    converted: false,
};

beforeEach(() => {
    session.state.isSignedIn = true;
    session.options.realProfileClient = false;
    navigateTo.mockClear();
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

/** What `page.tsx` returns, now. */
function pageResult(): Promise<ReactElement> {
    return page({ params: Promise.resolve({ locale: 'en-US' }) });
}

/** The providers the route stands in, around what `page.tsx` returns. */
const providersFor =
    (client: FoodServiceClient, queryClient: QueryClient) =>
    (result: ReactElement): ReactElement => (
        <LocaleProvider locale="en-US">
            <QueryClientProvider client={queryClient}>
                <FoodServiceProvider client={client} subject={undefined}>
                    {result}
                </FoodServiceProvider>
            </QueryClientProvider>
        </LocaleProvider>
    );

/** Draws what `page.tsx` returns, and answers a second drawing of its new result in the same root. */
async function draw(): Promise<{ readonly redraw: () => Promise<void> }> {
    const client = new FoodServiceClient({ baseUrl: 'https://food.test' });

    vi.spyOn(client, 'listSources').mockResolvedValue({ sources: [SOURCE] });

    const tree = providersFor(client, new QueryClient());
    const view = render(tree(await pageResult()));

    await screen.findByRole('heading', { level: 2, name: SOURCE.publisher });

    return {
        redraw: async () => {
            const result = await pageResult();

            act(() => {
                view.rerender(tree(result));
            });
        },
    };
}

/** Turns the live session on or off, as the sign-in library does while the page is open. */
function setSession(isSignedIn: boolean): void {
    act(() => {
        session.set(isSignedIn);
    });
}

const cardLink = (): HTMLElement => screen.getByRole('link', { name: /CC0/ });
const title = (): HTMLElement => screen.getByRole('heading', { level: 1, name: 'Data sources' });
const signIn = (): HTMLElement => screen.getByRole('link', { name: 'Sign in' });

describe('/legal/sources frames', () => {
    it('gives a reader without a session the public header and the list, with no app navigation and no Back', async () => {
        session.state.isSignedIn = false;
        await draw();

        expect(signIn()).toBeTruthy();
        expect(screen.queryByRole('navigation')).toBeNull();
        expect(screen.queryByRole('link', { name: /^Back/ })).toBeNull();
        expect(screen.queryByRole('button', { name: /^Back/ })).toBeNull();
    });

    it('gives a cook the page inside the shell, without the public header', async () => {
        await draw();

        expect(screen.getAllByRole('navigation').length).toBeGreaterThan(0);
        expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
    });
});

describe('/legal/sources when the session yields no token', () => {
    it('stays on the page, and shows the public frame once the session turns off', async () => {
        window.history.pushState({}, '', '/en-US/legal/sources');
        session.options.realProfileClient = true;
        const { redraw } = await draw();

        // The shell's profile read has asked for a token by now and got none.
        await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
        setSession(false);
        await redraw();

        expect(navigateTo).not.toHaveBeenCalled();
        expect(signIn()).toBeTruthy();
    });
});

describe('/legal/sources focus when the frame changes', () => {
    it('F1: a session ends with focus in the page: the title takes it, and keeps it', async () => {
        const { redraw } = await draw();

        cardLink().focus();
        setSession(false);

        expect(document.activeElement).toBe(title());

        await redraw();

        expect(document.activeElement).toBe(title());
    });

    it('F2: focus that the reader moved in the new frame stays there', async () => {
        const { redraw } = await draw();

        cardLink().focus();
        setSession(false);
        signIn().focus();
        await redraw();

        expect(document.activeElement).toBe(signIn());
    });

    it('F3: with focus nowhere, nothing takes it', async () => {
        const { redraw } = await draw();

        setSession(false);
        await redraw();

        expect(document.activeElement).toBe(document.body);
    });

    it('F4: a session that appears moves lost focus to the title too', async () => {
        session.state.isSignedIn = false;
        const { redraw } = await draw();

        cardLink().focus();
        setSession(true);

        expect(document.activeElement).toBe(title());

        await redraw();

        expect(document.activeElement).toBe(title());
    });
});

/**
 * The public page's frame and its states. jsdom lays nothing out, so what is asked is the structure the stylesheet reads:
 * one box holds the header and the page, and the sea stands behind the list or, with no list, at the foot.
 */
describe('/legal/sources, the public frame', () => {
    /** Draws the public page over a server that answers `respond`, and counts what the page asked it. */
    async function drawPublic(
        respond: (input: RequestInfo | URL) => Response,
    ): Promise<{ readonly asked: () => number }> {
        session.state.isSignedIn = false;
        const fetch = vi.fn((input: RequestInfo | URL) => Promise.resolve().then(() => respond(input)));
        const result = await pageResult();

        render(
            providersFor(
                new FoodServiceClient({ baseUrl: 'https://food.test', fetch }),
                createAppQueryClient(),
            )(result),
        );

        return {
            asked: () =>
                fetch.mock.calls.filter(([input]) =>
                    (input instanceof Request ? input.url : input.toString()).includes('/foods/sources'),
                ).length,
        };
    }

    const sea = (): Element[] => [...document.querySelectorAll('[data-public-sea]')];

    it('holds the header and the page in one box, with the sea hidden from a screen reader behind the list', async () => {
        await drawPublic(() => Response.json({ sources: [SOURCE] }));
        await screen.findByRole('heading', { level: 2, name: SOURCE.publisher });

        const box = document.querySelector('[data-public-capsule]')?.parentElement;

        expect(box?.hasAttribute('data-public-page')).toBe(true);
        expect(screen.getByRole('main').parentElement).toBe(box);
        expect(sea().map((part) => part.getAttribute('data-public-sea'))).toEqual(['list']);
        expect(sea()[0]?.getAttribute('aria-hidden')).toBe('true');
    });

    it('after 429 shows the failure with Try again, puts the sea at the foot, and asks once', async () => {
        let status = 429;
        const { asked } = await drawPublic(() =>
            status === 429 ? new Response('', { status }) : Response.json({ sources: [SOURCE] }),
        );

        await screen.findByRole('button', { name: 'Try again' });

        expect(sea().map((part) => part.getAttribute('data-public-sea'))).toEqual(['foot']);
        expect(asked()).toBe(1);

        status = 200;
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

        expect(await screen.findByRole('heading', { level: 2, name: SOURCE.publisher })).toBeTruthy();
    });

    it('gives the title focus when a retry succeeds, as Try again leaves with the failure', async () => {
        let status = 429;

        await drawPublic(() => (status === 429 ? new Response('', { status }) : Response.json({ sources: [SOURCE] })));
        const retry = await screen.findByRole('button', { name: 'Try again' });

        retry.focus();
        status = 200;
        fireEvent.click(retry);
        await screen.findByRole('heading', { level: 2, name: SOURCE.publisher });

        expect(document.activeElement).toBe(title());
    });

    it('shows a reader without an account the card in the same order as a cook sees it (AE1)', async () => {
        const ciqual: DataSourceView = {
            ...SOURCE,
            id: 'ciqual',
            shortName: 'Ciqual',
            name: 'Ciqual French food composition table',
            publisher: 'Anses',
            edition: '2025',
            licenceName: 'Licence Ouverte / Open Licence 2.0',
            attribution: 'Anses. 2025. Table de composition nutritionnelle des aliments Ciqual.',
            converted: true,
        };

        await drawPublic(() => Response.json({ sources: [ciqual] }));
        const card = await screen.findByRole('region', { name: ciqual.publisher });
        const leaves = [...card.querySelectorAll('h2, p, dt, dd, a')].filter(
            (node) => node.querySelector('h2, p, dt, dd, a') === null,
        );

        expect(leaves.map((node) => node.textContent)).toEqual([
            'Anses',
            'Ciqual French food composition table',
            'Edition',
            '2025',
            'License',
            'Licence Ouverte / Open Licence 2.0\u00a0↗',
            'Credit',
            'Anses. 2025. Table de composition nutritionnelle des aliments Ciqual.',
            'We converted some of its values to the units this app uses.',
            'Source website\u00a0↗',
        ]);
    });

    it('offline says that it loads on its own, with no Try again', async () => {
        onlineManager.setOnline(false);

        try {
            await drawPublic(() => {
                throw new TypeError('Failed to fetch');
            });

            expect(await screen.findByText('Waiting for a connection. This loads on its own.')).toBeTruthy();
            expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
            expect(sea().map((part) => part.getAttribute('data-public-sea'))).toEqual(['foot']);
        } finally {
            onlineManager.setOnline(true);
        }
    });
});
