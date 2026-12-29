/**
 * Component tests for the mobile RecipeListScreen (react-native-web under jsdom — see `vitest.native.config.ts`). The
 * screen puts the shared native recipe-list FRAME around a suspense read of the caller's library: `Suspense` renders the
 * loading fallback, the error boundary the load error (its retry refetches, and it keeps the create dial), and once
 * settled the RESULTS render the chips, the narrowed rows and the refresh notice.
 *
 * REWRITTEN for the suspense conversion: the read goes through the REAL hooks over a network-guarded fake client
 * (`renderWithRecipeClient`), with a settled page SEEDED into the query cache so it renders synchronously — where the
 * old file mocked `useRecipes` and fed the screen status flags a suspense read no longer exposes. The transport-level
 * chain (a real client over a fetch double, including a hung request) stays in `RecipeListScreen.liveSeam.native.test.tsx`.
 *
 * ⚠️ UPDATED for slice 4: the seed is the whole-library read (`library`), the copy is the overhaul's, and the cards are
 * links. A facet past the first page is pinned at the component level by the web container test and here below.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessibilityInfo } from 'react-native';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, onlineManager } from '@tanstack/react-query';
import type { Recipe } from '@kitchensink/recipe-core';
import type { ReactElement } from 'react';

import { renderWithRecipeClient } from '@commise/test-utils';
import { recipeQueries } from '@kitchensink/recipe-service-client';
import { createFakeRecipeServiceClient } from '@kitchensink/recipe-service-client/testing';

import { RecipeListScreen } from '../../src/screens/RecipeListScreen.js';
import { inNavigation } from '../__fixtures__/inNavigation.js';
import { makeLibraryData, makePublicRecipe, makeRecipePage } from '../__fixtures__/recipes.js';

// react-native-web does not implement `sendAccessibilityEvent`; the heading hand-off is asserted as the call it makes.
vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return { ...actual, AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() } };
});

// This file is not about nutrition, so the lookup is stubbed to "no batch covers this recipe" — the branch that renders
// no nutrition line at all. The wiring itself is covered by `tests/screens/screenNutrition.native.test.tsx`.
vi.mock('@commise/features-recipes/hooks', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@commise/features-recipes/hooks')>()),
    useRecipeNutritionBatches: () => () => null,
}));

// The grid/list choice is an account setting (ADR-0059). The shared hook has its own tests over a real cache
// (`tests/hooks/useRecipeViewSetting.native.test.tsx`); here the screen is shown what each state of it draws.
const { useRecipeViewSettingMock } = vi.hoisted(() => ({ useRecipeViewSettingMock: vi.fn() }));

vi.mock('../../src/hooks/useRecipeViewSetting.js', () => ({ useRecipeViewSetting: useRecipeViewSettingMock }));

/** The fake client and request cache each test renders over. */
let client: ReturnType<typeof createFakeRecipeServiceClient>;
let queryClient: QueryClient;

/** Put a SETTLED library in the cache, so the suspense read renders it with no fetch. */
function seedLibrary(recipes: readonly Recipe[]): void {
    queryClient.setQueryData(
        recipeQueries(client).library({ sortBy: 'updatedAt' }).queryKey,
        makeLibraryData(recipes) as never,
    );
}

function render(ui: ReactElement) {
    return renderWithRecipeClient(inNavigation(ui), client, { queryClient });
}

const noop = (): void => undefined;

/** The one text input: the header's stand-in for a screen reader carries the same name, so the name alone is two nodes. */
function searchInput(): HTMLInputElement {
    return screen.getByLabelText('Search your recipes', { selector: 'input' });
}

afterEach(() => {
    cleanup();
    onlineManager.setOnline(true);
});

beforeEach(() => {
    vi.clearAllMocks();
    useRecipeViewSettingMock.mockReturnValue({ viewChoice: undefined, chooseView: vi.fn(), saveFailed: false });
    client = createFakeRecipeServiceClient();
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    // Unseeded, a read stays pending — the loading state.
    vi.spyOn(client, 'listRecipes').mockReturnValue(new Promise(() => {}));
});

describe('RecipeListScreen — while the library loads', () => {
    it('keeps the heading and search field on screen, and shows the loading region under them', () => {
        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);

        expect(screen.getByRole('heading', { name: 'Recipes' })).toBeTruthy();
        expect(searchInput()).toBeTruthy();
        expect(screen.getByLabelText('Loading recipes')).toBeTruthy();
        expect(screen.queryByLabelText('Quick filters')).toBeNull();
    });

    it('mounts NO create control while the library is loading, so none can vanish as it settles', () => {
        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);

        expect(screen.queryByRole('button', { name: 'New recipe' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Add a recipe' })).toBeNull();
    });
});

// §3.4 (first fetch in flight: none; offline or load error: shown). The button is the FRAME's, outside the read boundary:
// ⚠️ NEW, because it used to live inside the boundary, where a paused (offline) read never rendered it at all.
// Designer, 2026-11-02: while Try again (or a pull from the failed state) retries, the SAME loading state shows, never the
// stale failure and never a blank list. The Suspense version did this by unmounting the failure; a failed query keeps
// its error status while it refetches, so the read says it.
describe('RecipeListScreen — Try again shows the loading state while it retries', () => {
    it('swaps the failure for the loading skeleton until the retry answers', async () => {
        vi.spyOn(client, 'listRecipes')
            .mockRejectedValueOnce(new Error('network down'))
            .mockReturnValue(new Promise(() => {}));
        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);
        await screen.findByRole('alert');

        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

        await waitFor(() => expect(screen.getByLabelText('Loading recipes')).toBeTruthy());
        expect(screen.queryByRole('alert')).toBeNull();
    });
});

// Plan `recipesScrollPlan.md`: the screen reads the library without suspending, so the search field is ONE node for the
// whole life of the screen. The header will move into the list's scroller in a later step; this pins that the read
// states never remount the field, because a remount drops the keyboard in the middle of a word.
describe('RecipeListScreen — the search field survives every read state', () => {
    it('is the same node while the library loads, settles and a retry fails', async () => {
        vi.spyOn(client, 'listRecipes').mockRejectedValue(new Error('network down'));
        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);
        const field = searchInput();

        await screen.findByRole('alert');
        expect(searchInput()).toBe(field);

        act(() => {
            seedLibrary([makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' })]);
        });
        await screen.findByText('Weeknight Pasta');
        expect(searchInput()).toBe(field);
    });
});

describe('RecipeListScreen — the floating create button, by the library`s state', () => {
    const create = () => screen.queryByRole('button', { name: 'New recipe' });

    it('offline with nothing cached (the first fetch parks): shown, and opens the editor', async () => {
        onlineManager.setOnline(false);
        const onCreateRecipe = vi.fn();
        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={onCreateRecipe} />);

        fireEvent.click(await screen.findByRole('button', { name: 'New recipe' }));

        expect(onCreateRecipe).toHaveBeenCalledTimes(1);
    });

    it('warm and populated: present on the first render, and a refetch does not take it away', () => {
        seedLibrary([makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' })]);
        queryClient
            .getQueryCache()
            .find({ queryKey: recipeQueries(client).library({ sortBy: 'updatedAt' }).queryKey })
            ?.setState({ fetchStatus: 'fetching' });
        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);

        expect(create()).toBeTruthy();
    });

    it('empty (the first run): absent, because the first-run block is the one create control', () => {
        seedLibrary([]);
        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);

        expect(create()).toBeNull();
        expect(screen.getByRole('button', { name: 'Add a recipe' })).toBeTruthy();
    });

    it('a focused floating button stays when the library turns empty, and goes once focus leaves it', async () => {
        seedLibrary([makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' })]);
        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);
        const button = screen.getByRole('button', { name: 'New recipe' });
        act(() => button.focus());

        act(() => {
            seedLibrary([]);
        });
        await screen.findByRole('button', { name: 'Add a recipe' });
        expect(create()).toBeTruthy();

        act(() => button.blur());

        await waitFor(() => expect(create()).toBeNull());
    });

    it('loading, then empty: never appears; loading, then populated: appears', async () => {
        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);
        expect(create()).toBeNull();

        act(() => {
            seedLibrary([makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' })]);
        });

        expect(await screen.findByRole('button', { name: 'New recipe' })).toBeTruthy();
    });
});

describe('RecipeListScreen — a failed load', () => {
    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('shows an alert and loads the library from Try again', async () => {
        const list = vi
            .spyOn(client, 'listRecipes')
            .mockRejectedValueOnce(new Error('network down'))
            .mockResolvedValue(makeRecipePage([makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' })]));

        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);

        expect(await screen.findByRole('alert')).toBeTruthy();
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        });

        expect(await screen.findByRole('link', { name: 'Weeknight Pasta' })).toBeTruthy();
        expect(list).toHaveBeenCalledTimes(2);
    });

    it('⛔ keeps the create button over a failed load: one tap opens the editor (slice 8)', async () => {
        vi.spyOn(client, 'listRecipes').mockRejectedValue(new Error('network down'));
        const onCreateRecipe = vi.fn();

        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={onCreateRecipe} />);
        await screen.findByRole('alert');

        fireEvent.click(screen.getByRole('button', { name: 'New recipe' }));

        expect(onCreateRecipe).toHaveBeenCalledTimes(1);
    });

    it('⛔ keeps the typed search term across Try again — the term lives above the boundary', async () => {
        vi.spyOn(client, 'listRecipes')
            .mockRejectedValueOnce(new Error('network down'))
            .mockResolvedValue(
                makeRecipePage([
                    makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' }),
                    makePublicRecipe({ id: 'rec_2', title: 'Fish Tacos' }),
                ]),
            );

        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);
        await screen.findByRole('alert');
        fireEvent.change(searchInput(), { target: { value: 'taco' } });

        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        });

        expect(await screen.findByRole('link', { name: 'Fish Tacos' })).toBeTruthy();
        expect(searchInput().value).toBe('taco');
        expect(screen.queryByRole('link', { name: 'Weeknight Pasta' })).toBeNull();
    });
});

describe('RecipeListScreen — a failed refresh of the rows on screen', () => {
    it('⛔ keeps the rows and says the refresh failed, never the list error, and Try again refetches', async () => {
        seedLibrary([makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' })]);
        const list = vi
            .spyOn(client, 'listRecipes')
            .mockRejectedValueOnce(new Error('network down'))
            .mockResolvedValue(makeRecipePage([makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' })]));

        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);
        await act(async () => {
            await queryClient.refetchQueries({
                queryKey: recipeQueries(client).library({ sortBy: 'updatedAt' }).queryKey,
            });
        });

        // TanStack batches observer notifications onto a later tick, so the notice is awaited, not read synchronously.
        expect((await screen.findAllByText('We couldn’t refresh your recipes.')).length).toBeGreaterThan(0);
        expect(screen.getByRole('link', { name: 'Weeknight Pasta' })).toBeTruthy();
        expect(screen.queryByText('We couldn’t load your recipes.')).toBeNull();

        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        });

        expect(list).toHaveBeenCalledTimes(2);
    });

    it('⛔ moves the screen-reader cursor to the heading when a retry from the notice succeeds', async () => {
        seedLibrary([makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' })]);
        vi.spyOn(client, 'listRecipes')
            .mockRejectedValueOnce(new Error('network down'))
            .mockResolvedValue(makeRecipePage([makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' })]));

        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);
        await act(async () => {
            await queryClient.refetchQueries({
                queryKey: recipeQueries(client).library({ sortBy: 'updatedAt' }).queryKey,
            });
        });
        await screen.findAllByText('We couldn’t refresh your recipes.');

        // The notice is inside the read boundary and the heading outside it: the recovery has to cross.
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        });

        await vi.waitFor(() =>
            expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledWith(
                screen.getByRole('heading', { name: 'Recipes' }),
                'focus',
            ),
        );
    });
});

describe('RecipeListScreen — an empty library', () => {
    it('shows the empty message and forwards the first-run CTA to onCreateRecipe', () => {
        seedLibrary([]);
        const onCreateRecipe = vi.fn();

        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={onCreateRecipe} />);

        expect(screen.getByText('Your recipe box is empty')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Add a recipe' }));

        expect(onCreateRecipe).toHaveBeenCalledTimes(1);
    });
});

describe('RecipeListScreen — a populated library', () => {
    beforeEach(() => {
        seedLibrary([
            makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' }),
            makePublicRecipe({ id: 'rec_2', title: 'Fish Tacos' }),
        ]);
    });

    it('renders a pluralized count and one row per recipe', () => {
        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);

        expect(screen.getByText('2 recipes')).toBeTruthy();
        expect(screen.getByRole('link', { name: 'Weeknight Pasta' })).toBeTruthy();
        expect(screen.getByRole('link', { name: 'Fish Tacos' })).toBeTruthy();
    });

    it('draws the My recipes and Collections segments the host hands it, and reports a tapped segment', () => {
        const onSelect = vi.fn();
        const segments = {
            current: 'mine' as const,
            href: { mine: '/recipes', collections: '/collections' },
            onSelect,
        };

        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} segments={segments} />);

        expect(screen.getByRole('tab', { name: 'My recipes', selected: true })).toBeTruthy();
        expect(screen.getByRole('tab', { name: 'Collections', selected: false })).toBeTruthy();
        expect(screen.getByLabelText('Search your recipes', { selector: 'input' })).toBeTruthy();

        fireEvent.click(screen.getByRole('tab', { name: 'Collections' }));

        expect(onSelect).toHaveBeenCalledWith('collections');
    });

    it('forwards the selected recipe id upward', () => {
        const onSelectRecipe = vi.fn();

        render(<RecipeListScreen onSelectRecipe={onSelectRecipe} onCreateRecipe={noop} />);
        fireEvent.click(screen.getByRole('link', { name: 'Fish Tacos' }));

        expect(onSelectRecipe).toHaveBeenCalledWith('rec_2');
    });

    it('filters the loaded recipes by title as the search value changes', () => {
        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);
        fireEvent.change(searchInput(), { target: { value: 'taco' } });

        expect(screen.getByRole('link', { name: 'Fish Tacos' })).toBeTruthy();
        expect(screen.queryByRole('link', { name: 'Weeknight Pasta' })).toBeNull();
        expect(screen.getByText('1 recipe')).toBeTruthy();
    });

    it('says NO MATCH — not first-run copy — when the search filters every row out, and keeps the dial', () => {
        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);
        fireEvent.change(searchInput(), { target: { value: 'zzz' } });

        expect(screen.getByText('No recipes match')).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Add a recipe' })).toBeNull();
        expect(screen.getByRole('button', { name: 'New recipe' })).toBeTruthy();
    });
});

describe('RecipeListScreen — quick-filter chips (L4)', () => {
    it('derives chips from the loaded dietary flags + cuisine and filters by an active chip', () => {
        seedLibrary([
            makePublicRecipe({
                id: 'rec_1',
                title: 'Weeknight Pasta',
                dietaryFlags: ['Vegetarian'],
                cuisine: 'Italian',
            }),
            makePublicRecipe({ id: 'rec_2', title: 'Sunday Roast', dietaryFlags: [], cuisine: 'British' }),
        ]);

        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);
        fireEvent.click(screen.getByText('Vegetarian'));

        expect(screen.getByRole('link', { name: 'Weeknight Pasta' })).toBeTruthy();
        expect(screen.queryByRole('link', { name: 'Sunday Roast' })).toBeNull();
    });

    it('says NO MATCH when pressed CHIPS alone filter every row out', () => {
        // One chip can never empty the list (each is derived from a recipe carrying it); two that no recipe
        // satisfies together can — with no search term involved.
        seedLibrary([
            makePublicRecipe({
                id: 'rec_1',
                title: 'Weeknight Pasta',
                dietaryFlags: ['Vegetarian'],
                cuisine: 'British',
            }),
            makePublicRecipe({ id: 'rec_2', title: 'Sunday Roast', dietaryFlags: [], cuisine: 'Italian' }),
        ]);

        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);
        fireEvent.click(screen.getByText('Vegetarian'));
        fireEvent.click(screen.getByText('Italian'));

        expect(screen.getByText('No recipes match')).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Add a recipe' })).toBeNull();
    });

    it('surfaces an "Under 30 min" chip that filters to recipes under the 30-minute threshold (#4)', () => {
        seedLibrary([
            makePublicRecipe({ id: 'rec_1', title: 'Overnight Oats', totalTimeMinutes: 5 }),
            makePublicRecipe({ id: 'rec_2', title: "Grandma's Pasta", totalTimeMinutes: 45 }),
        ]);

        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);

        expect(screen.queryByText('quick')).toBeNull();
        fireEvent.click(screen.getByText('Under 30 min'));

        expect(screen.getByRole('link', { name: 'Overnight Oats' })).toBeTruthy();
        expect(screen.queryByRole('link', { name: "Grandma's Pasta" })).toBeNull();
    });

    it('omits the "Under 30 min" chip when no loaded recipe qualifies (other facets still render)', () => {
        seedLibrary([
            makePublicRecipe({ id: 'rec_1', title: "Grandma's Pasta", totalTimeMinutes: 45, cuisine: 'Italian' }),
        ]);

        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);

        const chips = screen.getByLabelText('Quick filters');
        expect(within(chips).getByText('Italian')).toBeTruthy();
        expect(within(chips).queryByText('Under 30 min')).toBeNull();
    });
});

describe('RecipeListScreen — the whole library (A11)', () => {
    it('⛔ offers and counts a facet held only past the first server page', () => {
        seedLibrary([
            ...Array.from({ length: 120 }, (_unused, index) =>
                makePublicRecipe({ id: `rec_${String(index)}`, title: `Recipe ${String(index)}`, cuisine: 'Thai' }),
            ),
            makePublicRecipe({ id: 'rec_late', title: 'Ceviche', cuisine: 'Peruvian' }),
        ]);

        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);

        expect(screen.getByText('121 recipes')).toBeTruthy();
        expect(screen.getByRole('checkbox', { name: 'Peruvian 1' })).toBeTruthy();
    });
});

describe('RecipeListScreen — the list/grid choice is an account setting', () => {
    beforeEach(() => {
        seedLibrary([makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' })]);
    });

    it.each(['grid', 'list'] as const)('CHOSEN: shows the %s the account holds', async (viewChoice) => {
        useRecipeViewSettingMock.mockReturnValue({ viewChoice, chooseView: vi.fn(), saveFailed: false });

        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);

        const label = viewChoice === 'grid' ? 'Grid view' : 'List view';

        expect((await screen.findByRole('radio', { name: label })).getAttribute('aria-checked')).toBe('true');
    });

    it('hands a choice to the setting', async () => {
        const chooseView = vi.fn();
        useRecipeViewSettingMock.mockReturnValue({ viewChoice: 'list', chooseView, saveFailed: false });

        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);
        fireEvent.click(await screen.findByRole('radio', { name: 'Grid view' }));

        expect(chooseView).toHaveBeenCalledWith('grid');
    });

    it('FAILED: says the choice was not saved, in an alert', async () => {
        useRecipeViewSettingMock.mockReturnValue({ viewChoice: 'list', chooseView: vi.fn(), saveFailed: true });

        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);

        expect((await screen.findByRole('alert')).textContent).toBe(
            'We couldn’t save your view. Try choosing it again.',
        );
    });

    it('SAVED: shows no alert', async () => {
        render(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />);

        await screen.findByRole('link', { name: 'Weeknight Pasta' });
        expect(screen.queryByRole('alert')).toBeNull();
    });
});
