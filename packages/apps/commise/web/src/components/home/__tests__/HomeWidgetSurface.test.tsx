// @vitest-environment jsdom
/**
 * Component tests for the web Home widget-surface HOST logic (US-000 / FR-046): discovery → curation →
 * render, the placeholder-vs-bespoke render split, the skip-unknown-id path, and the once-per-session nudge.
 * The host's seams (`container`, `renderers`) are injected with fakes so these assert the composition-root
 * behaviour without loading the real widget chunks — the real recipe slot's states live in
 * `RecipeWidgetSlot.test.tsx`, the chrome in `chrome/__tests__`, and the greeting in `HomeGreeting.test.tsx`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { lazy, type FC, type JSX } from 'react';

import {
    errorReporterToken,
    isPlaceholderHomeWidget,
    registerHomeWidget,
    resolveHomeWidgets,
    ROADMAP_WIDGET_IDS,
    type ErrorReporter,
    type HomeWidgetDescriptor,
} from '@commise/features-core';
import { useHomeNudge } from '@commise/features-core/home';
import { RECIPE_HOME_WIDGET_ID } from '@commise/features-recipes';
import { RESUME_COOKING_WIDGET_ID } from '@commise/features-cooking/home';
import { makeCookingWrapper } from '@commise/features-cooking/testing/web';
import { RECENT_RECIPE_LIMIT } from '@commise/features-recipes/widget';
import { renderWithProviders } from '@commise/test-utils';
import { recipeServiceKeys } from '@kitchensink/recipe-service-client';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { createContainer, type Container } from 'ditox';

// The profile hook hits Clerk + the identity API; stub it to a controllable tier + display name.
const { profileRef } = vi.hoisted(() => ({
    profileRef: {
        current: {
            data: {
                // Plan 2026-10-14-009: the nudge is an upsell, offered only under `upsell`.
                account: { paidFeatures: 'upsell' as 'granted' | 'upsell' | 'hidden' },
                user: { displayName: 'Jane Doe' as string | undefined },
            },
        },
    },
}));
// The shell's sidebar opens the editor through the router and its tab bar reads the route (slice 3).
vi.mock('next/navigation', async (importOriginal) => ({
    ...(await importOriginal<typeof import('next/navigation')>()),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
    usePathname: () => '/en-US',
}));
vi.mock('@/hooks/useUserProfile', () => ({ useUserProfile: () => profileRef.current }));
// `useSearchShortcut` (in the shell) reads the viewer's settings (D19); this suite is not about the shortcut.
vi.mock('@/hooks/useUserSettings', () => ({ useUserSettings: () => ({ data: { searchShortcut: true } }) }));

// `homeContainer` binds `errorReporterToken` to a real Sentry-backed reporter; mocked (never loaded for real)
// so importing it here doesn't require a live Sentry client under test.
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }));

// The host's own suite proves what it draws; here only the place it takes matters.
vi.mock('../ResumeCookingHost', () => ({ ResumeCookingHost: () => <div>open-dishes-host</div> }));

const { HomeWidgetSurface } = await import('../HomeWidgetSurface');
const { homeContainer } = await import('../homeContainer');

afterEach(() => {
    cleanup();
    profileRef.current.data.account.paidFeatures = 'upsell';
    vi.useRealTimers();
});

/** A registrable LIVE descriptor with an inert loader (the injected renderer is what actually draws). */
const makeLiveDescriptor = (id: string): HomeWidgetDescriptor => ({
    id,
    load: () => Promise.resolve({ default: (): null => null }),
    defaultWeight: 1,
});

/** A registrable PLACEHOLDER descriptor whose loader resolves the supplied skeleton component. */
const makePlaceholderDescriptor = (id: string, Skeleton: FC): HomeWidgetDescriptor => ({
    kind: 'placeholder',
    id,
    // Waits on a capability that is NOT live in these tests, so the placeholder stays eligible.
    capability: `${id}-capability`,
    load: () => Promise.resolve({ default: Skeleton }),
    defaultWeight: 1,
});

/** A container pre-registered with the given descriptors. */
const containerWith = (...descriptors: readonly HomeWidgetDescriptor[]): Container => {
    const container = createContainer();

    for (const descriptor of descriptors) {
        registerHomeWidget(container, descriptor);
    }

    return container;
};

const { Wrapper } = makeCookingWrapper();

const renderSurface = (props: Parameters<typeof HomeWidgetSurface>[0], queryClient = new QueryClient()): void => {
    renderWithProviders(
        <QueryClientProvider client={queryClient}>
            <Wrapper>
                <HomeWidgetSurface {...props} />
            </Wrapper>
        </QueryClientProvider>,
    );
};

/** The floating create button: the one the `nav:` breakpoint hides from 840, where the sidebar holds New recipe. */
const floatingCreate = (): HTMLElement | undefined =>
    screen.queryAllByRole('button', { name: 'New recipe' }).find((button) => button.className.includes('nav:hidden'));

const recentKey = recipeServiceKeys.recipeList({ pageSize: RECENT_RECIPE_LIMIT });
const recentPage = (total: number) => ({ data: [], total, page: 1, pageSize: RECENT_RECIPE_LIMIT, hasMore: false });

/** A cache whose recent-recipes page has settled with `total` recipes: Home's warm, populated state. */
const warmClient = (total: number): QueryClient => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(recentKey, recentPage(total));

    return queryClient;
};

const FakeRecipeWidget: FC = () => <div>fake-recipe-widget</div>;

describe('HomeWidgetSurface (web) — host composition', () => {
    it('renders the greeting as the page’s one H1, no avatar in its row, the create button after it, and the region', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 4, 31, 14, 0, 0));

        // ⚠️ REWRITTEN: the cache is now POPULATED. With nothing cached the button yields (first fetch in flight), so
        // the old assertion that it sits after the H1 only held because the old rule showed it while loading.
        renderSurface(
            {
                container: containerWith(makeLiveDescriptor(RECIPE_HOME_WIDGET_ID)),
                renderers: { [RECIPE_HOME_WIDGET_ID]: FakeRecipeWidget },
            },
            warmClient(3),
        );

        // Slice 3 (`buildSpec.md` §4.2): the greeting IS the page's large title, its only H1; the
        // floating create button comes right after it in DOM order (§3.4). The header carries NO avatar (owner ruling
        // 2026-11-11, N3: Profile is the You tab and the sidebar's first row).
        const heading = screen.getByRole('heading', { level: 1, name: /^Good afternoon/u });
        const fab = screen
            .getAllByRole('button', { name: 'New recipe' })
            .find((button) => button.className.includes('nav:hidden'));

        expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
        expect(screen.getByRole('region', { name: 'Home' })).toBeTruthy();
        // The sidebar's profile row is the one entry named "Profile"; the tab bar's is named "You"; the header has none.
        expect(screen.getAllByRole('link', { name: /^Profile/u })).toHaveLength(1);
        expect(screen.getByRole('link', { name: 'You' }).getAttribute('href')).toBe('/en-US/profile');
        // The title row is the heading's text block and its row; the create button after it is the header's other child.
        expect(heading.parentElement?.parentElement?.querySelector('a, button')).toBeNull();
        expect(fab).toBeDefined();
        expect(heading.compareDocumentPosition(fab as HTMLElement) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    // §3.4 (first fetch in flight: none; offline or load error: shown; first run: start buttons). The six states of the
    // floating button, read from the query cache. ⚠️ REWRITTEN from "hides the floating create button while the cook has
    // no recipes", which pinned only the settled-empty state and so let the button mount while loading and vanish when
    // the empty page arrived.
    describe('the floating create button, by the library`s state', () => {
        const surface = (queryClient: QueryClient): void =>
            renderSurface(
                {
                    container: containerWith(makeLiveDescriptor(RECIPE_HOME_WIDGET_ID)),
                    renderers: { [RECIPE_HOME_WIDGET_ID]: FakeRecipeWidget },
                },
                queryClient,
            );

        afterEach(() => {
            onlineManager.setOnline(true);
        });

        it('loading: absent, and never appears before the page settles', () => {
            const queryClient = new QueryClient();
            queryClient
                .getQueryCache()
                .build(queryClient, { queryKey: recentKey })
                .setState({ fetchStatus: 'fetching' });
            surface(queryClient);

            expect(floatingCreate()).toBeUndefined();
        });

        it('loading to empty: it was never there to vanish', async () => {
            const queryClient = new QueryClient();
            surface(queryClient);
            expect(floatingCreate()).toBeUndefined();

            await act(async () => {
                queryClient.setQueryData(recentKey, recentPage(0));
            });

            expect(floatingCreate()).toBeUndefined();
        });

        it('loading to populated: it appears when the page settles', async () => {
            const queryClient = new QueryClient();
            surface(queryClient);

            await act(async () => {
                queryClient.setQueryData(recentKey, recentPage(2));
            });

            await waitFor(() => expect(floatingCreate()).toBeDefined());
        });

        it('empty (the first run): absent', async () => {
            surface(warmClient(0));

            await waitFor(() => expect(floatingCreate()).toBeUndefined());
        });

        it('populated and warm: present from the first frame', () => {
            surface(warmClient(3));

            expect(floatingCreate()).toBeDefined();
        });

        it('warm and refetching: still judged by the cached page', () => {
            const queryClient = warmClient(3);
            queryClient.getQueryCache().find({ queryKey: recentKey })?.setState({ fetchStatus: 'fetching' });
            surface(queryClient);

            expect(floatingCreate()).toBeDefined();
        });

        it('unreachable, offline (paused with nothing cached): shown', async () => {
            const queryClient = new QueryClient();
            queryClient.getQueryCache().build(queryClient, { queryKey: recentKey }).setState({ fetchStatus: 'paused' });
            surface(queryClient);

            await waitFor(() => expect(floatingCreate()).toBeDefined());
        });

        it('unreachable, load error (nothing cached): shown', async () => {
            const queryClient = new QueryClient();
            queryClient
                .getQueryCache()
                .build(queryClient, { queryKey: recentKey })
                .setState({ status: 'error', fetchStatus: 'idle', error: new Error('503') });
            surface(queryClient);

            await waitFor(() => expect(floatingCreate()).toBeDefined());
        });

        it('family-wide: a populated library cached by My recipes shows it before Home`s own page settles', () => {
            const queryClient = new QueryClient();
            queryClient.setQueryData(recipeServiceKeys.recipeLibrary({ sortBy: 'title' }), {
                pages: [{ data: [], total: 4, hasMore: false, nextFirstPage: 2 }],
                pageParams: [1],
            });
            surface(queryClient);

            expect(floatingCreate()).toBeDefined();
        });

        // The focus rule: a button that has focus when the library moves to a state that yields stays until focus leaves.
        it('a focused floating button stays when the library turns empty, and goes once focus leaves it', async () => {
            const queryClient = warmClient(3);
            surface(queryClient);
            const button = floatingCreate() as HTMLElement;
            act(() => button.focus());

            await act(async () => {
                queryClient.setQueryData(recentKey, recentPage(0));
                // TanStack tells subscribers on a 0 ms timer; let it fire, or the assertion below runs before the screen has heard.
                await new Promise((resolve) => setTimeout(resolve, 0));
            });
            expect(floatingCreate()).toBeDefined();

            act(() => button.blur());

            await waitFor(() => expect(floatingCreate()).toBeUndefined());
        });
    });

    it('sits the greeting on the page canvas, not inside a gradient card', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 4, 31, 14, 0, 0));

        renderSurface({
            container: containerWith(makeLiveDescriptor(RECIPE_HOME_WIDGET_ID)),
            renderers: { [RECIPE_HOME_WIDGET_ID]: FakeRecipeWidget },
        });

        // "No box in a box" (`docs/design/uiOverhaul/buildSpec.md` §1.6): the greeting card is deleted. The page canvas
        // already carries the beach-glow wash, so the greeting sits on it rather than in a second gradient card.
        let node: HTMLElement | null = screen.getByRole('heading', { level: 1, name: /^Good afternoon/u });

        for (; node !== null; node = node.parentElement) {
            expect(node.style.backgroundImage, 'a gradient surface wraps the greeting').not.toContain(
                'linear-gradient',
            );
        }
    });

    it('renders the bespoke slot for a live widget whose id has a registered renderer', async () => {
        renderSurface({
            container: containerWith(makeLiveDescriptor(RECIPE_HOME_WIDGET_ID)),
            renderers: { [RECIPE_HOME_WIDGET_ID]: FakeRecipeWidget },
        });

        expect(await screen.findByText('fake-recipe-widget')).toBeTruthy();
    });

    it('keeps the rest of Home on screen while a LAZY bespoke widget is still loading (a Suspense boundary per widget)', async () => {
        // A bespoke renderer may itself be `React.lazy` (the recipe slot is code-split). Home's widget-surface contract
        // is a per-widget ErrorBoundary + Suspense, so one widget still resolving must leave the greeting and its
        // siblings drawn: without the boundary the pending chunk suspends the whole surface.
        const Pending = lazy<FC>(() => new Promise<{ default: FC }>(() => undefined));
        const Sibling: FC = () => <div>fake-sibling-widget</div>;

        renderSurface({
            container: containerWith(makeLiveDescriptor(RECIPE_HOME_WIDGET_ID), makeLiveDescriptor('sibling')),
            renderers: { [RECIPE_HOME_WIDGET_ID]: Pending, sibling: Sibling },
        });

        expect(await screen.findByText('fake-sibling-widget')).toBeTruthy();
        expect(screen.getByRole('heading', { name: /^Good (morning|afternoon|evening)|^Still up/u })).toBeTruthy();
    });

    it('renders a placeholder through its loader seam (skeleton), not through the bespoke renderer map', async () => {
        // A placeholder descriptor has no entry in `renderers`; the host must still draw it, via its `load`.
        const Skeleton: FC = () => <div>fake-skeleton</div>;

        renderSurface({
            container: containerWith(
                makeLiveDescriptor(RECIPE_HOME_WIDGET_ID),
                makePlaceholderDescriptor('meal-plan', Skeleton),
            ),
            renderers: { [RECIPE_HOME_WIDGET_ID]: FakeRecipeWidget },
        });

        expect(await screen.findByText('fake-skeleton')).toBeTruthy();
        expect(await screen.findByText('fake-recipe-widget')).toBeTruthy();
    });

    it('leads with the recent recipes and groups the placeholders under one "Coming soon" heading (F2, §4.2)', async () => {
        const Skeleton: FC = () => <div>fake-skeleton</div>;

        renderSurface({
            container: containerWith(
                makePlaceholderDescriptor('nutrition', Skeleton),
                makeLiveDescriptor(RECIPE_HOME_WIDGET_ID),
            ),
            renderers: { [RECIPE_HOME_WIDGET_ID]: FakeRecipeWidget },
        });

        const recipes = await screen.findByText('fake-recipe-widget');
        const group = screen.getByRole('region', { name: 'Coming soon' });

        expect(within(group).getByRole('heading', { level: 2, name: 'Coming soon' })).toBeTruthy();
        expect(within(group).getByText('Meal plans, a grocery list and daily nutrition are on the way.')).toBeTruthy();
        expect(await within(group).findByText('fake-skeleton')).toBeTruthy();
        expect(within(group).queryByText('fake-recipe-widget')).toBeNull();
        expect(recipes.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('puts the week beside nutrition on a wide Home, one to two (D209)', async () => {
        const Skeleton: FC = () => <div>fake-skeleton</div>;

        renderSurface({
            container: containerWith(
                makePlaceholderDescriptor('nutrition', Skeleton),
                makePlaceholderDescriptor('meal-plan', Skeleton),
            ),
            renderers: {},
        });

        const [nutrition, week] = await screen.findAllByText('fake-skeleton');

        expect(nutrition?.closest('[class*="col-span"]')?.className).toBe('@wide/main:col-span-1');
        expect(week?.closest('[class*="col-span"]')?.className).toBe('@wide/main:col-span-2');
    });

    it('draws no "Coming soon" heading once no placeholder remains', async () => {
        renderSurface({
            container: containerWith(makeLiveDescriptor(RECIPE_HOME_WIDGET_ID)),
            renderers: { [RECIPE_HOME_WIDGET_ID]: FakeRecipeWidget },
        });

        await screen.findByText('fake-recipe-widget');

        expect(screen.queryByRole('heading', { name: 'Coming soon' })).toBeNull();
    });

    it('aligns Home to the start of the content column, never centred (F21, §1.3)', () => {
        renderSurface({
            container: containerWith(makeLiveDescriptor(RECIPE_HOME_WIDGET_ID)),
            renderers: { [RECIPE_HOME_WIDGET_ID]: FakeRecipeWidget },
        });

        const column = screen.getByRole('region', { name: 'Home' }).parentElement as HTMLElement;

        expect(column.className).toContain('max-w-page');
        expect(column.className).not.toContain('mx-auto');
    });

    it('SKIPS a live widget whose id has no renderer instead of crashing (graceful version skew)', async () => {
        // `mystery` is a LIVE descriptor (no `kind`), registered but absent from `renderers` — so it is not
        // a placeholder and has no bespoke slot. A host that did not guard this would render `<undefined />`.
        renderSurface({
            container: containerWith(makeLiveDescriptor(RECIPE_HOME_WIDGET_ID), makeLiveDescriptor('mystery')),
            renderers: { [RECIPE_HOME_WIDGET_ID]: FakeRecipeWidget },
        });

        expect(await screen.findByText('fake-recipe-widget')).toBeTruthy();
        expect(screen.queryByText('mystery')).toBeNull();
    });

    it('reports a widget render failure to the injected error reporter and shows a fallback, not a blank (B23/DA9)', () => {
        // The boundary's `onError` routes to the reporter resolved from the INJECTED `errorReporterToken` —
        // never a hard-coded Sentry import — so this asserts against a fake bound onto the test's own container.
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const reportError: ErrorReporter = vi.fn();

        const Boom: FC = () => {
            throw new Error('widget boom');
        };

        const container = containerWith(makeLiveDescriptor(RECIPE_HOME_WIDGET_ID));
        container.bindValue(errorReporterToken, reportError);

        renderSurface({
            container,
            renderers: { [RECIPE_HOME_WIDGET_ID]: Boom },
        });

        // The throw is caught → a localized fallback replaces the silent null, and the injected reporter was
        // called with the error plus the widget's id as context.
        expect(screen.queryByText('fake-recipe-widget')).toBeNull();
        expect(screen.getByText('This section couldn’t load.')).toBeTruthy();
        // ANNOUNCED, not merely painted: this fallback appears only after the widget has already failed
        // mid-session, so a plain <p> (what web shipped) told a screen-reader user nothing at all. It is a
        // POLITE `status`, not an assertive `alert` — see `HomeWidgetErrorNotice.test.tsx`. Same failure,
        // same treatment, both platforms (FR-044 / §14).
        // The one status that SAYS something: the app's snackbar host keeps its own, empty, mounted (UI-overhaul slice 2).
        expect(screen.getAllByRole('status').filter((region) => region.textContent !== '')).toHaveLength(1);
        expect(screen.queryByRole('alert')).toBeNull();
        expect(reportError).toHaveBeenCalledWith(expect.any(Error), { widget: RECIPE_HOME_WIDGET_ID });

        consoleError.mockRestore();
    });

    it('leaves a PLACEHOLDER failure silent — there is no widget content to explain the loss of (mobile parity)', async () => {
        // Deliberate asymmetry, matched on both platforms: a roadmap skeleton is ITSELF a stand-in for a
        // feature that has not shipped, so a notice in its place would announce the failure of something the
        // viewer was never promised. Only the REPORTING is mandatory on this arm. Pinning it here means a
        // well-meaning "make the two boundaries consistent" change has to argue with a test — the mirror of
        // the same guard in `mobile/tests/components/home/HomeWidgetSurface.native.test.tsx`.
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const reportError: ErrorReporter = vi.fn();

        const Boom: FC = () => {
            throw new Error('placeholder boom');
        };

        const container = containerWith(
            makeLiveDescriptor(RECIPE_HOME_WIDGET_ID),
            makePlaceholderDescriptor('meal-plan', Boom),
        );
        container.bindValue(errorReporterToken, reportError);

        renderSurface({ container, renderers: { [RECIPE_HOME_WIDGET_ID]: FakeRecipeWidget } });

        // The placeholder loads through `next/dynamic`, so its throw lands a tick later — wait for the REPORT
        // (the observable proof the boundary fired) before asserting the notice is absent, or this passes
        // vacuously against a surface that simply had not rendered the failing placeholder yet.
        await waitFor(() => {
            expect(reportError).toHaveBeenCalledWith(expect.any(Error), { widget: 'meal-plan' });
        });

        expect(screen.queryByText('This section couldn’t load.')).toBeNull();
        // The app's snackbar host keeps its own status region mounted; no OTHER status may appear here.
        expect(screen.queryAllByRole('status').filter((region) => region.textContent !== '')).toHaveLength(0);
        expect(screen.queryByRole('alert')).toBeNull();

        consoleError.mockRestore();
    });

    it('shows the subscription nudge at most once per session across repeated gated taps', async () => {
        const user = userEvent.setup();

        const GatedWidget: FC = (): JSX.Element => {
            const { trigger } = useHomeNudge();

            return (
                <button type="button" onClick={trigger}>
                    gate
                </button>
            );
        };

        renderSurface({
            container: containerWith(makeLiveDescriptor(RECIPE_HOME_WIDGET_ID)),
            renderers: { [RECIPE_HOME_WIDGET_ID]: GatedWidget },
        });
        const gate = await screen.findByRole('button', { name: 'gate' });

        await user.click(gate);
        expect(screen.getByRole('dialog', { name: 'Unlock Commise Pro' })).toBeTruthy();

        await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Maybe later' }));
        expect(screen.queryByRole('dialog')).toBeNull();

        await user.click(gate);
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    // ── Plan 2026-10-14-009 D14 (owner ruling 2026-10-13): the nudge is an upsell, behind the paid-features gate.
    it.each(['granted', 'hidden'] as const)('⛔ never shows the subscription nudge under %s', async (state) => {
        const user = userEvent.setup();
        profileRef.current.data.account.paidFeatures = state;

        const GatedWidget: FC = (): JSX.Element => {
            const { trigger } = useHomeNudge();

            return (
                <button type="button" onClick={trigger}>
                    gate
                </button>
            );
        };

        renderSurface({
            container: containerWith(makeLiveDescriptor(RECIPE_HOME_WIDGET_ID)),
            renderers: { [RECIPE_HOME_WIDGET_ID]: GatedWidget },
        });

        await user.click(await screen.findByRole('button', { name: 'gate' }));

        expect(screen.queryByRole('dialog')).toBeNull();
    });
});

describe('homeContainer (web) — v1 registration', () => {
    it('registers the live recipe widget AND the roadmap placeholders (005–009 are skeletons, not absent)', () => {
        const descriptors = resolveHomeWidgets(homeContainer);
        const ids = descriptors.map((descriptor) => descriptor.id);

        // The live recipe widget is present…
        expect(ids).toContain(RECIPE_HOME_WIDGET_ID);

        // …and so is every roadmap placeholder — CR-001 replaced "gated widgets are absent" with skeletons.
        for (const roadmapId of ROADMAP_WIDGET_IDS) {
            expect(ids).toContain(roadmapId);
        }
    });

    it('registers the roadmap ids as placeholder-arm descriptors, and the recipe id as a live one', () => {
        const byId = new Map(resolveHomeWidgets(homeContainer).map((descriptor) => [descriptor.id, descriptor]));

        for (const roadmapId of ROADMAP_WIDGET_IDS) {
            const descriptor = byId.get(roadmapId);
            expect(descriptor && isPlaceholderHomeWidget(descriptor)).toBe(true);
        }

        for (const liveId of [RECIPE_HOME_WIDGET_ID, RESUME_COOKING_WIDGET_ID]) {
            const live = byId.get(liveId);
            expect(live && isPlaceholderHomeWidget(live)).toBe(false);
        }
    });

    it('draws the open dishes through their host, above two “Coming soon” cards', async () => {
        renderSurface({}, warmClient(3));

        const group = screen.getByRole('region', { name: 'Coming soon' });

        expect(await screen.findByText('open-dishes-host')).toBeTruthy();
        expect(within(group).queryByText('open-dishes-host')).toBeNull();
        expect(await within(group).findAllByRole('region')).toHaveLength(2);
    });
});
