/**
 * Integration component test for the mobile `HomeScreen` (US-000 / FR-046 / U8). Rendered via
 * react-native-web under jsdom (see `vitest.native.config.ts`), it composes the REAL Home widget surface
 * (greeting + chrome + curated widgets) so the U8 brand adoption is verified end-to-end through the screen
 * the navigator actually mounts — not only at the surface/leaf unit level.
 *
 * What it pins:
 *  - the greeting sits on the app canvas, not in a gradient card (`docs/design/uiOverhaul/buildSpec.md` §1.6), and
 *  - the roadmap placeholders sit under one "Coming soon" heading, after the recent recipes (`buildSpec.md` §4.2).
 *
 * The heavy leaves the screen pulls in are stubbed exactly as every other native screen test does: the
 * safe-area context and `useUserProfile` (real modules import native/Clerk code that will not parse under
 * jsdom), Sentry (so importing `homeContainer` does not drag in its native module graph), and the recipe
 * service `useRecipes` hook (so the live recipe widget renders without a query client). Real gradient
 * rendering is emulator-only (Maestro) — here it resolves to the marked jsdom stub.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';

import { makeCookingWrapper } from '@commise/features-cooking/testing/mobile';
import { renderWithProviders } from '@commise/test-utils';
import { act, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, onlineManager, type Query } from '@tanstack/react-query';
import { RECENT_RECIPE_LIMIT } from '@commise/features-recipes/widget';
import { recipeServiceKeys } from '@kitchensink/recipe-service-client';

// The open dishes' host reads the session, which the host's own suite covers. This one only presses "Continue".
vi.mock('../../src/components/home/ResumeCookingHost.js', async () => {
    const { useContext } = await import('react');
    const { Pressable, Text } = await import('react-native');
    const { ResumeCookingRoutesContext } = await import('../../src/components/home/resumeCookingRoutes.js');

    return {
        ResumeCookingHost: () => {
            const routes = useContext(ResumeCookingRoutesContext);

            return (
                <Pressable accessibilityRole="button" onPress={() => routes?.onContinue('r1')}>
                    <Text>continue-dish</Text>
                </Pressable>
            );
        },
    };
});

vi.mock('@sentry/react-native', () => ({ captureException: vi.fn() }));

// Zero insets by default; the landscape case sets distinct per-edge values, so one applied to the wrong edge fails.
const safeArea = vi.hoisted(() => ({ insets: { top: 0, bottom: 0, left: 0, right: 0 } }));

vi.mock('react-native-safe-area-context', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useSafeAreaInsets: () => safeArea.insets,
    SafeAreaProvider: ({ children }: { readonly children?: unknown }) => children,
}));

vi.mock('../../src/hooks/useUserProfile.js', () => ({
    useUserProfile: () => ({ data: { account: { paidFeatures: 'hidden' }, user: { displayName: 'Jane Doe' } } }),
}));

// The live recipe widget slot reads the viewer's recent recipes; a resolved empty page renders the widget's
// empty state with no query client, keeping this screen-level render self-contained.
vi.mock('@kitchensink/recipe-service-client/hooks', () => ({
    // U5 — the analytics emitter's context read; a resolved stub keeps emission inert in leaf tests.
    useRecipeServiceClient: () => ({ emitAnalyticsEvents: async () => undefined }),
    useRecipes: () => ({ isLoading: false, data: { data: [], nextCursor: undefined } }),
}));

const { HomeScreen } = await import('../../src/screens/HomeScreen.js');
const { ScrollHost } = await import('@commise/ui/scroll-host');

// jsdom's window is 0 high, which is a low window (D4). A phone's is not.
vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(844);
window.dispatchEvent(new Event('resize'));

afterEach(() => {
    cleanup();
    onlineManager.setOnline(true);
    vi.useRealTimers();
    safeArea.insets = { top: 0, bottom: 0, left: 0, right: 0 };
});

const noop = (): void => undefined;

const { Wrapper } = makeCookingWrapper();

/** Render Home in its scroll host, as the Home tab's root does, handing back a way to scroll it. */
function renderHome(
    onCreateRecipe = noop,
    queryClient = new QueryClient(),
    routes = { onOpenRecipe: noop as (id: string) => void, onContinueCooking: noop as (id: string) => void },
): { scroll: (y: number) => void } {
    const seen: { scroll?: (y: number) => void } = {};

    renderWithProviders(
        <QueryClientProvider client={queryClient}>
            <Wrapper>
                <ScrollHost>
                    {(bind) => {
                        seen.scroll = (y) => {
                            bind.onScroll({
                                nativeEvent: {
                                    contentOffset: { y },
                                    layoutMeasurement: { height: 800 },
                                    contentSize: { height: 3000 },
                                },
                            });
                        };

                        return (
                            <HomeScreen
                                scrollBind={bind}
                                onOpenRecipes={noop}
                                {...routes}
                                onCreateRecipe={onCreateRecipe}
                                onPasteIngredients={noop}
                                onFindOnDiscover={noop}
                            />
                        );
                    }}
                </ScrollHost>
            </Wrapper>
        </QueryClientProvider>,
    );

    return { scroll: (y) => act(() => seen.scroll?.(y)) };
}

/**
 * Slice 3 (`buildSpec.md` §4.2, §3.3, §3.4): Home's large title is the greeting with the cook's name, its action the
 * avatar (Profile, pushed); the floating "New recipe" sits over the screen's foot. There is no condensed bar.
 */
describe('HomeScreen (mobile) — the large title, the avatar and the create button', () => {
    it('opens cooking, not the recipe, from a dish’s “Continue”', async () => {
        const routes = { onOpenRecipe: vi.fn(), onContinueCooking: vi.fn() };
        renderHome(noop, new QueryClient(), routes);

        fireEvent.click(await screen.findByRole('button', { name: 'continue-dish' }));

        expect(routes.onContinueCooking).toHaveBeenCalledWith('r1');
        expect(routes.onOpenRecipe).not.toHaveBeenCalled();
    });

    it('greets the cook by name in the screen’s one header, on the canvas', () => {
        renderHome();

        const heading = screen.getByRole('heading', { name: /, Jane Doe\??$/u });

        expect(heading.closest('[data-commise-stub="linear-gradient"]')).toBeNull();
    });

    // Owner ruling 2026-11-11, N3: no title row carries the avatar. Profile is the You tab, so Home draws no entry to it.
    it('draws no avatar in the title row: Profile is the You tab', () => {
        renderHome();

        expect(screen.queryByRole('button', { name: /^Profile/u })).toBeNull();
    });

    // §3.4 (first fetch in flight: none; offline or load error: shown; first run: start buttons). ⚠️ REWRITTEN: the old
    // tests expected the button with NOTHING cached and hid it only for a settled empty page, so it mounted while
    // loading and vanished when the empty page arrived. Nothing cached is now "loading": no button.
    describe('the floating create button, by the library`s state', () => {
        const recentKey = recipeServiceKeys.recipeList({ pageSize: RECENT_RECIPE_LIMIT });
        const page = (total: number) => ({
            data: [],
            total,
            page: 1,
            pageSize: RECENT_RECIPE_LIMIT,
            hasMore: false,
        });
        const create = () => screen.queryByRole('button', { name: 'New recipe' });

        const withState = (state: Parameters<Query['setState']>[0]) => {
            const queryClient = new QueryClient();
            queryClient.getQueryCache().build(queryClient, { queryKey: recentKey }).setState(state);

            return queryClient;
        };

        it('populated and warm: floats over the screen from the first frame', () => {
            const queryClient = new QueryClient();
            queryClient.setQueryData(recentKey, page(3));
            renderHome(noop, queryClient);

            expect(create()).toBeTruthy();
        });

        it('loading: absent', () => {
            renderHome(noop, withState({ fetchStatus: 'fetching' }));

            expect(create()).toBeNull();
        });

        it('loading, then empty: it never appears, so it cannot vanish', async () => {
            const queryClient = new QueryClient();
            renderHome(noop, queryClient);
            expect(create()).toBeNull();

            act(() => {
                queryClient.setQueryData(recentKey, page(0));
            });

            await waitFor(() => expect(create()).toBeNull());
        });

        it('loading, then populated: appears when the page settles', async () => {
            const queryClient = new QueryClient();
            renderHome(noop, queryClient);

            act(() => {
                queryClient.setQueryData(recentKey, page(2));
            });

            expect(await screen.findByRole('button', { name: 'New recipe' })).toBeTruthy();
        });

        // §3.4: the first run's own start buttons (Add your first recipe, Paste ingredients) take the button's place.
        it('empty (the first run): absent', async () => {
            const queryClient = new QueryClient();
            queryClient.setQueryData(recentKey, page(0));
            renderHome(noop, queryClient);

            await waitFor(() => expect(create()).toBeNull());
        });

        it('warm and refetching: still judged by the cached page', () => {
            const queryClient = new QueryClient();
            queryClient.setQueryData(recentKey, page(3));
            queryClient.getQueryCache().find({ queryKey: recentKey })?.setState({ fetchStatus: 'fetching' });
            renderHome(noop, queryClient);

            expect(create()).toBeTruthy();
        });

        it('unreachable, offline (paused, nothing cached): shown', async () => {
            // Really offline: the widget's own read (mounted under the screen) parks its first fetch.
            onlineManager.setOnline(false);
            renderHome();

            expect(await screen.findByRole('button', { name: 'New recipe' })).toBeTruthy();
        });

        it('unreachable, load error (nothing cached): shown', async () => {
            renderHome(noop, withState({ status: 'error', fetchStatus: 'idle', error: new Error('503') }));

            expect(await screen.findByRole('button', { name: 'New recipe' })).toBeTruthy();
        });

        it('opens the editor when pressed', async () => {
            const onCreateRecipe = vi.fn();
            const queryClient = new QueryClient();
            queryClient.setQueryData(recentKey, page(1));
            renderHome(onCreateRecipe, queryClient);

            fireEvent.click(await screen.findByRole('button', { name: 'New recipe' }));

            expect(onCreateRecipe).toHaveBeenCalledOnce();
        });

        // The focus rule: a button that has focus when the library moves to a state that yields stays until focus leaves.
        it('a focused floating button stays when the library turns empty, and goes once focus leaves it', async () => {
            const queryClient = new QueryClient();
            queryClient.setQueryData(recentKey, page(3));
            renderHome(noop, queryClient);
            const button = screen.getByRole('button', { name: 'New recipe' });
            act(() => button.focus());

            act(() => {
                queryClient.setQueryData(recentKey, page(0));
            });
            // Let the cache notification reach the screen before judging that the button stayed.
            await waitFor(() => expect(screen.getByRole('button', { name: 'Add your first recipe' })).toBeTruthy());
            expect(create()).toBeTruthy();

            act(() => button.blur());

            await waitFor(() => expect(create()).toBeNull());
        });
    });

    // Rewritten for the Home header board (designer, 2026-11-02): Home has NO condensed title bar. The old test pinned the
    // bar as hidden at the top; the contract is now that no second copy of the greeting ever exists, scrolled or not.
    it('has no condensed title bar: the greeting exists once, even after the page scrolls past it', () => {
        const { scroll } = renderHome();

        expect(screen.getAllByText(/, Jane Doe\??$/u)).toHaveLength(1);
        scroll(600);
        expect(screen.getAllByText(/, Jane Doe\??$/u)).toHaveLength(1);
        expect(screen.queryAllByText(/, Jane Doe\??$/u).some((n) => n.getAttribute('aria-hidden') === 'true')).toBe(
            false,
        );
    });

    it('still renders the roadmap placeholders under the recent recipes', async () => {
        renderHome();

        expect(await screen.findByText('Today’s nutrition')).toBeTruthy();
        expect(screen.getByRole('heading', { name: 'Coming soon' })).toBeTruthy();
    });
});
