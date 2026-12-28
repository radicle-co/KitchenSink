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
import { FoodServiceClient, type DataSourceView } from '@kitchensink/food-service-client';
import { FoodServiceProvider } from '@kitchensink/food-service-client/hooks';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => {
    const listeners = new Set<() => void>();
    const state = { isSignedIn: true };

    return {
        state,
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
        getToken: async () => null,
    }),
    useClerk: () => ({}),
}));
vi.mock('@clerk/nextjs/server', () => ({ auth: vi.fn() }));
vi.mock('next/navigation', async (importOriginal) => ({
    ...(await importOriginal<typeof import('next/navigation')>()),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
    usePathname: () => '/en-US/legal/sources',
}));
vi.mock('@/lib/identityServiceClient', () => ({
    createProfileServiceClient: () => ({ getMe: () => new Promise(() => undefined) }),
}));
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
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

/** What `page.tsx` returns, now. */
function pageResult(): Promise<ReactElement> {
    return page({ params: Promise.resolve({ locale: 'en-US' }) });
}

/** Draws what `page.tsx` returns, and answers a second drawing of its new result in the same root. */
async function draw(): Promise<{ readonly redraw: () => Promise<void> }> {
    const client = new FoodServiceClient({ baseUrl: 'https://food.test' });

    vi.spyOn(client, 'listSources').mockResolvedValue({ sources: [SOURCE] });

    const queryClient = new QueryClient();
    const tree = (result: ReactElement): ReactElement => (
        <LocaleProvider locale="en-US">
            <QueryClientProvider client={queryClient}>
                <FoodServiceProvider client={client} subject={undefined}>
                    {result}
                </FoodServiceProvider>
            </QueryClientProvider>
        </LocaleProvider>
    );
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
