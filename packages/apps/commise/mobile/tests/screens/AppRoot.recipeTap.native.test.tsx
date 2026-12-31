/**
 * Integration test for the Home → recipe-detail navigation chain (mobile).
 *
 * Updated for the recipe detail rebuild (fix/im-recipedetail, b2b1294bc): the title moved from a heading-role Text
 * to a header-role View that wraps the Text, so the heading is found by the text's heading ANCESTOR.
 *
 * This is the test that actually proves the feature: it renders the REAL `AppRoot` with the REAL `HomeScreen`,
 * `HomeWidgetSurface`, `RecipeWidgetSlot`, the real lazily-loaded recipe widget, and the real shared card
 * leaves — then taps a "Recent recipes" card and asserts the recipes surface opens on THAT recipe's detail.
 * Each seam in the chain has its own unit test, but only this one fails if any single link is unwired, which
 * is precisely how the original defect survived: every leaf already accepted `onSelectRecipe`, and the host
 * simply never passed one, so the cards rendered inert with nothing failing.
 *
 * It lives in its own file (mirroring `CollectionDetailScreen.pullGuard.native.test.tsx`) because
 * `AppRoot.native.test.tsx` stubs `HomeScreen` wholesale to drive the root error boundary, and `vi.mock` is
 * file-scoped — a real Home cannot coexist with that stub.
 *
 * NOTE on navigation: this app deliberately has NO Expo Router / react-navigation (see `AppRoot`'s B13 note).
 * The chain is `RecipeWidgetSlot` → `HomeWidgetSurface` → `HomeScreen` → `AppRoot`'s destination state →
 * `RecipesScreen`'s seeded stack, which is what these assertions walk.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type FC, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';

import { renderWithProviders } from '@commise/test-utils';

import { makeRecipeDetail, makeRecipePage, makePublicRecipe } from '../__fixtures__/recipes.js';

vi.mock('@sentry/react-native', () => ({ captureException: vi.fn() }));

vi.mock('react-native-safe-area-context', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaProvider: ({ children }: { readonly children?: unknown }) => children,
}));

vi.mock('../../src/hooks/useUserProfile.js', () => ({
    useUserProfile: () => ({ data: { account: { paidFeatures: 'hidden' }, user: { displayName: 'Jane Doe' } } }),
}));

vi.mock('../../src/hooks/useDeleteAccount.js', () => ({
    useDeleteAccount: () => ({ mutate: () => undefined, isPending: false }),
}));
vi.mock('@clerk/expo', () => ({ useAuth: () => ({ signOut: () => undefined }) }));

/** The recipe the Home widget lists and the detail then resolves — ONE id threaded through the whole chain. */

// The screens under test now START the deferred calorie batch (ADR-0079 §6) through this shared hook, which
// reaches the real recipe-service client and query cache. This file is not about nutrition, so the lookup is
// stubbed to "no batch covers this recipe" — the branch that renders no nutrition line at all, leaving every
// assertion below unchanged. The wiring itself is covered by `tests/screens/screenNutrition.native.test.tsx`.
vi.mock('@commise/features-recipes/hooks', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@commise/features-recipes/hooks')>()),
    useRecipeNutritionBatches: () => () => null,
}));

const TAPPED = makePublicRecipe({ id: 'rec_home_tap', title: 'Weeknight Pasta' });
/** A second recipe, so a chain that hardcoded "the first card" cannot pass. */
const OTHER = makePublicRecipe({ id: 'rec_other', title: 'Herb Risotto' });

const { getRecipeByIdMock, listRecipesMock } = vi.hoisted(() => ({
    getRecipeByIdMock: vi.fn(),
    listRecipesMock: vi.fn(),
}));

// `AppRoot` statically imports every screen, so the recipe-service hook surface must cover both the Home
// widget's list query and the detail screen's single-recipe query (plus the mutations the detail composes).
vi.mock('@kitchensink/recipe-service-client/hooks', () => {
    const idle = { mutate: () => undefined, mutateAsync: async () => undefined, isPending: false, isError: false };

    return {
        // The Home widget reads its recent recipes through the client's `listRecipes`, and the detail screen its recipe
        // through `getRecipeById`, both via the query cache.
        useRecipeServiceClient: () => ({ listRecipes: listRecipesMock, getRecipeById: getRecipeByIdMock }),
        useInfiniteSearchRecipes: () => ({ isLoading: false, isError: false, data: undefined }),
        useCollectionsInfinite: () => ({ isLoading: false, isError: false, data: undefined }),
        useSearchIngredients: () => ({ isLoading: false, data: undefined }),
        useAllOwnerRecipes: () => ({ state: 'complete', recipes: [] }),
        useDeleteRecipe: () => idle,
        useSetRecipeVisibility: () => idle,
        // ADR-0073: the detail decides Make private from the cook's private slots; this file is not about them, so a slot is free.
        usePrivateSlots: () => ({ data: { kind: 'limited', used: 0, limit: 50 }, isPending: false }),
        // The detail screen reads a refused visibility write from the mutation cache under this key.
        RECIPE_VISIBILITY_MUTATION_KEY: ['recipe-service', 'mutations', 'recipeVisibility'],
        useSetRecipeRating: () => idle,
        useDeleteRecipeRating: () => idle,
        useCloneRecipe: () => idle,
        useCreateRecipe: () => idle,
        useUpdateRecipe: () => idle,
        useCreateIngredient: () => idle,
        useRequestAccountErasure: () => idle,
    };
});

// ⛔ Loaded at module scope, never inside the test: loading `AppRoot` transforms and evaluates every screen, and inside
// the test that cost counted against its timeout (6.4 s alone, past 20 s on a contended machine). `vi.mock` is hoisted
// above this line, so the mocks above are in force.
const { AppRoot } = await import('../../src/screens/AppRoot.js');
const { recipeHomeWidgetDescriptor } = await import('@commise/features-recipes');
const { createKeptSessionStore, KeptSessionContext } = await import('@commise/features-recipes/session');

// The Home widget is a lazy chunk the descriptor loads on first render. Loading it once here puts its transform in the
// module cache, so the lazy load inside the test resolves from cache instead of compiling the widget on the clock.
await recipeHomeWidgetDescriptor.load();

/** A fresh in-memory kept session per mount, as an app root mounts one; it writes nothing. */
const KeptScope: FC<{ readonly children: ReactNode }> = ({ children }) => {
    const [kept] = useState(() => {
        const store = createKeptSessionStore({
            port: {
                read: async () => null,
                write: async () => ({ ok: true }),
                remove: async () => undefined,
                keys: async () => [],
            },
            exclusiveOf: () => undefined,
            now: () => new Date().toISOString(),
            report: () => undefined,
            warn: () => undefined,
        });
        void store.scope('user_test');

        return store;
    });

    return <KeptSessionContext value={kept}>{children}</KeptSessionContext>;
};

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

describe('Home → recipe detail (mobile, end to end)', () => {
    it('opens the tapped recipe’s detail from a Home "Recent recipes" card', async () => {
        listRecipesMock.mockResolvedValue(makeRecipePage([TAPPED, OTHER]));
        getRecipeByIdMock.mockImplementation(async (id: string) => makeRecipeDetail({ id, title: 'Weeknight Pasta' }));

        // The app's providers mount the kept session above the root (`RecipeServiceGate`); so does this render.
        renderWithProviders(
            <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
                <KeptScope>
                    <AppRoot />
                </KeptScope>
            </QueryClientProvider>,
        );

        // The Home widget chunk loads lazily, so wait for the real card to appear.
        const card = await screen.findByRole('link', { name: 'Weeknight Pasta' });
        fireEvent.click(card);

        // The recipes surface opened on the TAPPED recipe — the id survived every hop.
        const readIds = () => getRecipeByIdMock.mock.calls.map(([id]: readonly unknown[]) => id);
        await vi.waitFor(() => expect(readIds()).toContain('rec_home_tap'));
        expect(readIds()).not.toContain('rec_other');
        // And we really left Home for the detail, pushed onto the Home tab: a recipe detail heading is present.
        // ⛔ Wait on a CHEAP signal, then make the role assertion ONCE. A `findByRole` polls an accessible-role query
        // over the whole document, and the hidden Home screen stays mounted beneath the detail; profiled, those polls
        // were ~220 ms of the ~400 ms between the tap and the heading, against ~35 ms of React rendering. On a saturated
        // CI runner that query work grows by an order of magnitude and runs on the same thread as the render it waits
        // for, so it used up the 5 s budget with the heading committed or about to be (CI, "Unable to find
        // role=heading"; reproduced locally with the test's core oversubscribed). Only the detail renders this title as
        // a heading (the hidden Home card shows it as plain text), and the detail commits in one go when its boundary
        // settles, so one match means the heading is there. The `getByRole` below is the same assertion as before.
        // The detail's title is a header View wrapping the large-title Text (recipe detail rebuild), so the text node is
        // INSIDE the heading, not the heading itself: match the text, then ask for its nearest heading ancestor.
        await waitFor(() =>
            expect(
                screen.queryAllByText('Weeknight Pasta').filter((node) => node.closest('[role="heading"]') !== null),
            ).toHaveLength(1),
        );
        expect(screen.getByRole('heading', { name: 'Weeknight Pasta' })).toBeTruthy();
        // 20s, not the 5s default. This is the heaviest test in the monorepo — the ONLY one that exceeds
        // 2s — because it deliberately renders the REAL `AppRoot` + REAL `HomeScreen`, waits for the
        // lazily-loaded widget chunk, and then drives a second screen. That integration depth IS the
        // test's value (it is what proves the tapped id survives every hop), so the cost is inherent
        // rather than a fixable slowness: ~1.5s idle, but ~5.4s when `turbo run test` saturates every
        // core across 39 packages, which tripped the default and made the whole monorepo run flake.
        // Raised HERE rather than as a global `testTimeout` on purpose — a repo-wide bump would mask
        // genuine slowness in the other 3000+ tests, which all finish well under 2s.
    }, 20_000);
});
