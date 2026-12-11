// @vitest-environment jsdom
/**
 * The `/legal/sources` route content (curated U25, design §S16): the Data sources page inside the shared shell,
 * reading food-service directly. The page's own states are covered by `DataSourcesScreen.test.tsx`; this suite
 * proves the route composes it, names itself, and owns the page's only `h1`.
 *
 * Its Back sits in the pinned bar below 840 and is the header's eyebrow from it; jsdom has no stylesheet, so both are in
 * its tree and the breakpoint is asserted through the classes that carry it (`expectOneBackInBarAndOneInHeader`).
 */
import { expectOneBackInBarAndOneInHeader, renderWithProviders } from '@commise/test-utils';
import { FoodServiceClient } from '@kitchensink/food-service-client';
import { FoodServiceProvider } from '@kitchensink/food-service-client/hooks';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The shell's sidebar opens the editor through the router and its tab bar reads the route (slice 3).
const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', async (importOriginal) => ({
    ...(await importOriginal<typeof import('next/navigation')>()),
    useRouter: () => ({ push, replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
    usePathname: () => '/en-US',
}));
vi.mock('@/lib/basePath', () => ({ withBasePath: (path: string) => path }));
vi.mock('@/hooks/useUserProfile', () => ({
    useUserProfile: () => ({ data: { user: { displayName: 'Ada' } } }),
}));
// `useSearchShortcut` (in the shell) reads the viewer's settings (D19); this suite is not about the shortcut.
vi.mock('@/hooks/useUserSettings', () => ({ useUserSettings: () => ({ data: { searchShortcut: true } }) }));

const { SourcesContent } = await import('../SourcesContent');

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

/** A food client whose sources read never settles, so the page stays in its loading state. */
function pendingClient(): FoodServiceClient {
    const client = new FoodServiceClient({
        baseUrl: 'https://food.test',
        fetch: () => Promise.reject(new Error('unstubbed network call')),
    });

    vi.spyOn(client, 'listSources').mockReturnValue(new Promise(() => undefined));

    return client;
}

describe('SourcesContent (U25)', () => {
    it('renders the Data sources page in the shell, with the only h1 and its own title', () => {
        renderWithProviders(
            <QueryClientProvider client={new QueryClient()}>
                <FoodServiceProvider client={pendingClient()} subject="user_1">
                    <SourcesContent />
                </FoodServiceProvider>
            </QueryClientProvider>,
        );

        expect(screen.getAllByRole('navigation').length).toBeGreaterThan(0);
        expect(screen.getAllByRole('heading', { level: 1 }).map((heading) => heading.textContent)).toEqual([
            'Data sources',
        ]);
        expect(screen.getByText('Loading data sources…')).toBeTruthy();
    });

    // §9.2: Data sources is reached from Profile and goes back to it.
    it('goes back to Profile, by a link a new tab can follow', async () => {
        renderWithProviders(
            <QueryClientProvider client={new QueryClient()}>
                <FoodServiceProvider client={pendingClient()} subject="user_1">
                    <SourcesContent />
                </FoodServiceProvider>
            </QueryClientProvider>,
        );

        const { bar: back } = expectOneBackInBarAndOneInHeader('Back to Profile');

        expect(back.getAttribute('href')).toBe('/en-US/profile');

        await userEvent.click(back);

        expect(push).toHaveBeenCalledWith('/en-US/profile');
    });
});
