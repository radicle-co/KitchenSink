/**
 * #710: a cook who scrolled the Recipes list, left it and came back finds it where they left it. What moves the place is a
 * row that arrives while another screen covers the list, so these rows assert what the list READS while covered and what
 * the FIRST render of the return draws.
 *
 * Both real navigators, the real list screen and the app's own query client: "covered" is what React Navigation's focus
 * says under the editor, under a screen of the tab's stack and on another tab. The other screens are stubbed down to the
 * writes they make, through the app's own cache rules.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { onlineManager, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { Text, View } from 'react-native';

import { createAppQueryClient } from '@commise/query';
import { renderWithRecipeClient } from '@commise/test-utils';
import type { Recipe } from '@kitchensink/recipe-core';
import { ForbiddenError, recipeQueries, type RecipeServiceClient } from '@kitchensink/recipe-service-client';
import {
    applyRecipeCreated,
    applyRecipeUpdated,
    useDeleteRecipe,
    useRecipeServiceClient,
} from '@kitchensink/recipe-service-client/hooks';
import { createFakeRecipeServiceClient } from '@kitchensink/recipe-service-client/testing';

import { makePublicRecipe, makeRecipeDetail, makeRecipePage } from '../__fixtures__/recipes.js';

vi.mock('@sentry/react-native', () => ({ captureException: vi.fn() }));
vi.mock('@clerk/expo', () => ({ useAuth: () => ({ userId: 'user_1' }) }));
vi.mock('../../src/hooks/useUserProfile.js', () => ({
    useUserProfile: () => ({ isError: false, data: { user: { displayName: 'Eliza Mendes' } } }),
}));
vi.mock('../../src/hooks/useRecipeViewSetting.js', () => ({
    useRecipeViewSetting: () => ({ viewChoice: undefined, chooseView: vi.fn(), saveFailed: false }),
}));
vi.mock('@commise/features-recipes/hooks', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@commise/features-recipes/hooks')>()),
    useRecipeNutritionBatches: () => () => null,
}));
// `RefreshControl` is inert under jsdom; the stand-in draws the pull and says when the spinner turns.
vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();
    const RefreshControl = ({
        refreshing,
        onRefresh,
        children,
    }: {
        refreshing: boolean;
        onRefresh: () => void;
        children?: ReactNode;
    }) =>
        createElement(
            'div',
            null,
            createElement('button', { type: 'button', onClick: onRefresh }, 'Pull to refresh'),
            refreshing ? createElement('span', null, 'Spinner turning') : null,
            children,
        );

    return {
        ...actual,
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() },
        RefreshControl,
    };
});

/** The server's recipes, newest first, and whether its next answers are held open. */
const server: { recipes: Recipe[]; held: boolean; answers: (() => void)[] } = {
    recipes: [],
    held: false,
    answers: [],
};

const recipe = (id: string, title: string): Recipe => makePublicRecipe({ id, title });
const PASTA = recipe('rec_pasta', 'Weeknight Pasta');
const TACOS = recipe('rec_tacos', 'Fish Tacos');
const SOUP = recipe('rec_soup', 'Leek Soup');

/** Home's recent page is short; the list asks for the largest page the endpoint takes. */
const HOME_PAGE_SIZE = 8;

/** A stub screen's button. */
const action = (label: string, onPress: () => void) => (
    <Text accessibilityRole="button" onPress={onPress}>
        {label}
    </Text>
);

vi.mock('../../src/screens/HomeScreen.js', () => ({
    HomeScreen: () => {
        const queryClient = useQueryClient();
        const remove = useDeleteRecipe();
        useQuery(recipeQueries(useRecipeServiceClient()).list({ pageSize: HOME_PAGE_SIZE }));

        return (
            <View>
                {action('Home creates the soup', () => {
                    server.recipes = [SOUP, ...server.recipes];
                    applyRecipeCreated(queryClient);
                })}
                {action('Home deletes the pasta', () => {
                    server.recipes = server.recipes.filter(({ id }) => id !== PASTA.id);
                    remove.mutate(PASTA.id);
                })}
            </View>
        );
    },
}));
vi.mock('../../src/screens/RecipeEditorScreen.js', () => ({
    RecipeEditorScreen: ({ onClose }: { onClose: () => void }) => {
        const queryClient = useQueryClient();

        return (
            <View>
                {action('Editor saves the soup', () => {
                    server.recipes = [SOUP, ...server.recipes];
                    applyRecipeCreated(queryClient);
                })}
                {action('Editor renames the pasta', () => {
                    server.recipes = server.recipes.map((entry) =>
                        entry.id === PASTA.id ? { ...entry, title: 'Sunday Pasta' } : entry,
                    );
                    void applyRecipeUpdated(queryClient, makeRecipeDetail({ id: PASTA.id, title: 'Sunday Pasta' }));
                })}
                {action('Editor closes', onClose)}
            </View>
        );
    },
}));
vi.mock('../../src/screens/RecipeDetailScreen.js', () => ({
    RecipeDetailScreen: ({ recipeId, onDeleted }: { recipeId: string; onDeleted: () => void }) => {
        const remove = useDeleteRecipe();

        return (
            <View>
                {action('Delete this recipe', () => {
                    server.recipes = server.recipes.filter(({ id }) => id !== recipeId);
                    remove.mutate(recipeId, { onSuccess: onDeleted });
                })}
            </View>
        );
    },
}));
vi.mock('../../src/screens/RecipeDiscoveryScreen.js', () => ({ RecipeDiscoveryScreen: () => <Text>Discover</Text> }));
vi.mock('../../src/screens/CollectionsScreen.js', () => ({ CollectionsScreen: () => null }));
vi.mock('../../src/screens/CookingModeScreen.js', () => ({ CookingModeScreen: () => null }));
vi.mock('../../src/screens/CollectionDetailScreen.js', () => ({ CollectionDetailScreen: () => null }));
vi.mock('../../src/screens/RecipeVersionsScreen.js', () => ({ RecipeVersionsScreen: () => null }));
vi.mock('../../src/screens/CollectionFormScreen.js', () => ({ CollectionFormScreen: () => null }));
vi.mock('../../src/screens/CollectionRecipePickerScreen.js', () => ({ CollectionRecipePickerScreen: () => null }));
vi.mock('../../src/screens/profile.js', () => ({ ProfileScreen: () => null }));
vi.mock('@commise/features-recipes/food-page/mobile', () => ({
    FoodDetailScreen: () => null,
    YourFoodsScreen: () => null,
}));
vi.mock('@commise/features-recipes/data-sources/mobile', () => ({ DataSourcesPushedScreen: () => null }));

const { AppRoot } = await import('../../src/screens/AppRoot.js');

let client: ReturnType<typeof createFakeRecipeServiceClient>;
let queryClient: QueryClient;
/** Set to make the next list answers fail: the server refusing, which the app does not retry. */
let failing = false;
let listRecipes: MockInstance<RecipeServiceClient['listRecipes']>;
let deleteRecipe: MockInstance<RecipeServiceClient['deleteRecipe']>;

beforeEach(() => {
    server.recipes = [PASTA, TACOS];
    server.held = false;
    server.answers = [];
    failing = false;
    client = createFakeRecipeServiceClient();
    queryClient = createAppQueryClient('browser');
    deleteRecipe = vi.spyOn(client, 'deleteRecipe').mockResolvedValue(undefined);
    listRecipes = vi.spyOn(client, 'listRecipes').mockImplementation(async (params) => {
        if (server.held) {
            await new Promise<void>((resolve) => server.answers.push(resolve));
        }

        if (failing) {
            throw new ForbiddenError('refused', 'NOT_OWNER');
        }

        return makeRecipePage(server.recipes.slice(0, params?.pageSize ?? server.recipes.length));
    });
});

afterEach(() => {
    cleanup();
    onlineManager.setOnline(true);
    queryClient.clear();
    vi.restoreAllMocks();
});

/** The list's own reads: every list read that is not Home's recent page. */
const libraryReads = (): number =>
    listRecipes.mock.calls.filter(([params]) => params?.pageSize !== HOME_PAGE_SIZE).length;

const press = (name: string): void => {
    fireEvent.click(screen.getByRole('button', { name }));
};

const tab = (name: string): void => {
    fireEvent.click(within(screen.getByRole('tablist', { name: 'Tabs' })).getByRole('tab', { name }));
};

const row = (title: string): HTMLElement | null => screen.queryByRole('link', { name: title });
const spinner = (): HTMLElement | null => screen.queryByText('Spinner turning');

/** Make a change, if any, and let what is started finish. */
const flush = async (change?: () => void): Promise<void> => {
    await act(async () => {
        change?.();
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
};

/** Open the Recipes tab and wait for the rows. */
async function openList(): Promise<void> {
    renderWithRecipeClient(<AppRoot />, client, { queryClient });
    tab('Recipes');
    await screen.findByRole('link', { name: 'Fish Tacos' });
}

/** Cover the list with the editor. */
async function openEditor(): Promise<void> {
    await openList();
    press('New recipe');
    await flush();
}

describe('the Recipes list while another screen covers it', () => {
    it('reads nothing under the editor, and reads once when the cook is back', async () => {
        await openEditor();
        const before = libraryReads();

        press('Editor saves the soup');
        await flush();
        expect(libraryReads()).toBe(before);

        press('Editor closes');
        expect(await screen.findByRole('link', { name: 'Leek Soup' })).toBeTruthy();
        expect(libraryReads()).toBe(before + 1);
    });

    it('reads nothing when another tab covers it', async () => {
        await openList();
        tab('Discover');
        await flush();
        const before = libraryReads();

        await flush(() => {
            applyRecipeCreated(queryClient);
        });
        await flush();
        expect(libraryReads()).toBe(before);

        tab('Recipes');
        await flush();
        expect(libraryReads()).toBe(before + 1);
    });

    it('shows its rows at once and reads nothing when nothing changed', async () => {
        await openEditor();
        const before = libraryReads();
        // Ten minutes of cooking: far past the age at which a read counts as old.
        const later = Date.now() + 10 * 60_000;
        vi.spyOn(Date, 'now').mockReturnValue(later);

        press('Editor closes');

        expect(row('Fish Tacos')).not.toBeNull();
        expect(spinner()).toBeNull();
        await flush();
        expect(libraryReads()).toBe(before);
    });

    it('reads once on the return when the phone was offline under the editor and the rows are old', async () => {
        await openEditor();
        const before = libraryReads();
        const later = Date.now() + 10 * 60_000;
        vi.spyOn(Date, 'now').mockReturnValue(later);

        await flush(() => {
            onlineManager.setOnline(false);
        });
        await flush(() => {
            onlineManager.setOnline(true);
        });
        press('Editor closes');
        await flush();

        expect(libraryReads()).toBe(before + 1);
    });
});

describe('a deleted recipe on the return', () => {
    /** Delete the tacos from their page, with every read after the delete held open. */
    async function deleteTacos(): Promise<void> {
        await openList();
        fireEvent.click(screen.getByRole('link', { name: 'Fish Tacos' }));
        await flush();
        server.held = true;
        press('Delete this recipe');
        await flush();
    }

    it('is gone on the first render of the return, and the count is one lower', async () => {
        await deleteTacos();

        expect(screen.getByText('1 recipe')).toBeTruthy();
        expect(row('Weeknight Pasta')).not.toBeNull();
        expect(row('Fish Tacos')).toBeNull();
    });

    it('does not come back when the read after the delete fails, and a pull fails too', async () => {
        await deleteTacos();
        failing = true;
        server.held = false;
        await flush(() => {
            server.answers.splice(0).forEach((answer) => {
                answer();
            });
        });
        await flush();

        press('Pull to refresh');
        await flush();

        expect(row('Fish Tacos')).toBeNull();
        expect(screen.getByText('1 recipe')).toBeTruthy();
    });

    it('is gone when the phone goes offline after the delete', async () => {
        await openList();
        fireEvent.click(screen.getByRole('link', { name: 'Fish Tacos' }));
        await flush();
        server.held = true;
        // The server says yes and the phone drops at once.
        deleteRecipe.mockImplementation(() => {
            onlineManager.setOnline(false);

            return Promise.resolve();
        });
        press('Delete this recipe');
        await flush();

        expect(row('Fish Tacos')).toBeNull();

        press('Pull to refresh');
        await flush();

        expect(row('Fish Tacos')).toBeNull();
        expect(row('Weeknight Pasta')).not.toBeNull();
    });

    it('is gone when it was deleted from Home', async () => {
        await openList();
        tab('Home');
        await flush();
        server.held = true;
        press('Home deletes the pasta');
        await flush();

        tab('Recipes');

        expect(row('Weeknight Pasta')).toBeNull();
        expect(row('Fish Tacos')).not.toBeNull();
    });
});

describe('a covered list that a delete leaves empty', () => {
    /** Leave the list, holding only the pasta, covered by Home. */
    async function coverPastaOnlyList(): Promise<void> {
        server.recipes = [PASTA];
        renderWithRecipeClient(<AppRoot />, client, { queryClient });
        tab('Recipes');
        await screen.findByRole('link', { name: 'Weeknight Pasta' });
        tab('Home');
        await flush();
    }

    it('reads again while it is still covered', async () => {
        await coverPastaOnlyList();
        const before = libraryReads();

        press('Home deletes the pasta');

        await waitFor(() => {
            expect(libraryReads()).toBe(before + 1);
        });
    });

    // A newer Home read with recipes keeps the LIBRARY "populated" while this list is empty, so only the list's own read
    // can say that it must wake.
    it('reads again although a newer Home read still holds recipes', async () => {
        await coverPastaOnlyList();
        press('Home creates the soup');
        await flush();
        const before = libraryReads();

        press('Home deletes the pasta');
        await waitFor(() => {
            expect(libraryReads()).toBe(before + 1);
        });
        await flush();
        server.held = true;
        tab('Recipes');

        expect(row('Leek Soup')).not.toBeNull();
    });
});

describe('the spinner', () => {
    it('does not turn for the read on the return', async () => {
        await openEditor();
        press('Editor saves the soup');
        server.held = true;

        press('Editor closes');
        await flush();

        expect(spinner()).toBeNull();
    });

    it.each(['works', 'fails'] as const)('turns for a pull until the read %s', async (outcome) => {
        await openList();
        server.held = true;

        press('Pull to refresh');
        await flush();
        expect(spinner()).not.toBeNull();

        failing = outcome === 'fails';
        await flush(() => {
            server.answers.splice(0).forEach((answer) => {
                answer();
            });
        });
        await flush();
        expect(spinner()).toBeNull();
    });

    it('stays still for the read on a return that follows a pull', async () => {
        await openList();
        press('Pull to refresh');
        await flush();
        press('New recipe');
        await flush();
        press('Editor saves the soup');
        server.held = true;

        press('Editor closes');
        await flush();

        expect(spinner()).toBeNull();
    });

    it('stops when the pulled read is cancelled', async () => {
        await openList();
        server.held = true;
        press('Pull to refresh');
        await flush();

        await act(async () => queryClient.cancelQueries());
        await flush();

        expect(spinner()).toBeNull();
    });

    it('stops while the pulled read waits for the network, and turns again when it goes on', async () => {
        await openList();
        listRecipes.mockRejectedValue(new TypeError('Network request failed'));

        onlineManager.setOnline(false);
        press('Pull to refresh');
        await waitFor(
            () => {
                expect(spinner()).toBeNull();
            },
            { timeout: 5_000 },
        );
        expect(queryClient.isFetching()).toBe(0);

        listRecipes.mockReturnValue(new Promise(() => {}));
        await flush(() => {
            onlineManager.setOnline(true);
        });
        await flush();

        expect(spinner()).not.toBeNull();
    });

    it('does not turn for Try again on the failed-refresh notice, which is busy instead', async () => {
        await openList();
        failing = true;
        await act(async () => {
            await queryClient.refetchQueries({
                queryKey: recipeQueries(client).library({ sortBy: 'updatedAt' }).queryKey,
            });
        });
        await screen.findAllByText('We couldn’t refresh your recipes.');
        failing = false;
        server.held = true;

        press('Try again');
        await flush();

        expect(screen.getByRole('button', { name: 'Try again' }).getAttribute('aria-busy')).toBe('true');
        expect(spinner()).toBeNull();
    });
});

describe('an edit that cannot be read yet', () => {
    it('keeps the old title offline, and shows the new one once the phone is online', async () => {
        await openEditor();
        press('Editor renames the pasta');
        listRecipes.mockRejectedValue(new TypeError('Network request failed'));
        onlineManager.setOnline(false);

        press('Editor closes');
        await flush();
        expect(row('Weeknight Pasta')).not.toBeNull();

        listRecipes.mockResolvedValue(makeRecipePage(server.recipes));
        await flush(() => {
            onlineManager.setOnline(true);
        });

        expect(await screen.findByRole('link', { name: 'Sunday Pasta' }, { timeout: 5_000 })).toBeTruthy();
    });
});
