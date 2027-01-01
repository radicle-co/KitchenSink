/**
 * Integration tests for the mobile cooking-mode screen (plan 0002, item 11): the REAL recipe-service hooks over a
 * network-guarded fake client, rendered through react-native-web, with only the session claims and the profile read
 * mocked. They pin what the pure policies cannot: the read hold across a REAL refetch (TanStack's `focusManager` is
 * wired to `AppState` in this app, so a return to the app refetches the recipe under a cook on a step), the cook-change
 * session boundary, and the read outcomes (404, failure, draft, no steps).
 */
import { RecipeStatus } from '@kitchensink/recipe-core';
import { NotFoundError, recipeQueries } from '@kitchensink/recipe-service-client';
import { createFakeRecipeServiceClient } from '@kitchensink/recipe-service-client/testing';
import { makeCookingWrapper } from '@commise/features-cooking/testing/mobile';
import { ReportPageFootContext } from '@commise/ui/popup-insets';
import { renderWithRecipeClient } from '@commise/test-utils';
import { QueryClient } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commonMessages } from '@commise/features-core/common';

import { useSessionClaims } from '../../src/hooks/useSessionClaims.js';
import { CookingModeScreen } from '../../src/screens/CookingModeScreen.js';
import { makeRecipeDetail } from '../__fixtures__/recipes.js';

// Hoisted, as the web sibling's mocks are, so the profile can be answered without a cast on the real hook's type.
const { useUserProfileMock } = vi.hoisted(() => ({ useUserProfileMock: vi.fn() }));

// A phone: the renderer has no window size of its own, and the place is written in full where there is room for it.
vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), width: 390, height: 844 }),
    };
});
vi.mock('../../src/hooks/useUserProfile.js', () => ({ useUserProfile: useUserProfileMock }));
vi.mock('../../src/hooks/useSessionClaims.js', () => ({ useSessionClaims: vi.fn() }));

const OWNER_ID = 'usr_1';
const FOUR = [
    { stepNumber: 1, instruction: 'Heat the oil.' },
    { stepNumber: 2, instruction: 'Add the onion.' },
    { stepNumber: 3, instruction: 'Roast for 40 min.' },
    { stepNumber: 4, instruction: 'Rest.' },
];
const settledProfile = { status: 'success', isLoading: false, data: { user: { id: 'usr_profile' } } };

/** The place line: the app writes a no-break space between its words, so a plain-space string never matches. */
const stepOf = (current: number, total: number): RegExp => new RegExp(`^Step\\s${current}\\sof\\s${total}$`, 'u');
const published = () =>
    makeRecipeDetail({ id: 'rec_1', ownerId: OWNER_ID, status: RecipeStatus.PUBLISHED, steps: FOUR });
const nextStep = () => screen.getByRole('button', { name: /^(Next step|Finish)/u });

const onLeave = vi.fn();
const onEdit = vi.fn();
const onHome = vi.fn();
const { Wrapper: CookingProviders } = makeCookingWrapper();
/** The screen under the providers the app root mounts: ticks, timer, snackbar host and hardware Back. */
const screenOf = () => (
    <CookingProviders>
        <CookingModeScreen recipeId="rec_1" routeKey="cook-route" onLeave={onLeave} onEdit={onEdit} onHome={onHome} />
    </CookingProviders>
);

beforeEach(() => {
    vi.mocked(useSessionClaims).mockReturnValue({ external_id: OWNER_ID });
    useUserProfileMock.mockReturnValue(settledProfile);
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.clearAllMocks();
});

/** Mount on a published recipe and walk to step 3, keeping the client and cache to refetch through. */
async function cookingOnStepThree() {
    const client = createFakeRecipeServiceClient();
    const read = vi.spyOn(client, 'getRecipeById').mockResolvedValue(published());
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = renderWithRecipeClient(screenOf(), client, { queryClient });
    await screen.findByText(stepOf(1, 4));
    fireEvent.click(nextStep());
    await screen.findByText(stepOf(2, 4));
    fireEvent.click(nextStep());
    expect(await screen.findByText(stepOf(3, 4))).toBeTruthy();

    return { client, read, queryClient, rerender: view.rerender };
}

describe('CookingModeScreen: the read outcomes', () => {
    it('cooks a published recipe from step 1', async () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'getRecipeById').mockResolvedValue(published());
        renderWithRecipeClient(screenOf(), client);

        expect(await screen.findByText(stepOf(1, 4))).toBeTruthy();
    });

    it('hands the route its leave when the cook presses Exit (mutant: onLeave dropped)', async () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'getRecipeById').mockResolvedValue(published());
        renderWithRecipeClient(screenOf(), client);
        await screen.findByText(stepOf(1, 4));

        fireEvent.click(screen.getByRole('button', { name: 'Exit cooking mode' }));

        expect(onLeave).toHaveBeenCalledTimes(1);
    });

    it('shows a 404 as not available', async () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'getRecipeById').mockRejectedValue(new NotFoundError('Recipe not found'));
        renderWithRecipeClient(screenOf(), client);

        expect(await screen.findByText(commonMessages.en.recipeUnavailable)).toBeTruthy();
    });

    it('shows a recipe with no steps as such', async () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'getRecipeById').mockResolvedValue(
            makeRecipeDetail({
                id: 'rec_1',
                ownerId: OWNER_ID,
                status: RecipeStatus.PUBLISHED,
                steps: [{ stepNumber: 1, instruction: ' ' }],
            }),
        );
        renderWithRecipeClient(screenOf(), client);

        expect(await screen.findByText('This recipe has no steps yet')).toBeTruthy();
    });
});

describe('CookingModeScreen: no decision while the viewer is unknown', () => {
    it('decides nothing and paints only the loading frame, then decides once the viewer is known', async () => {
        vi.mocked(useSessionClaims).mockReturnValue({});
        useUserProfileMock.mockReturnValue({ status: 'pending', isLoading: true, data: undefined });
        const client = createFakeRecipeServiceClient();
        const read = vi.spyOn(client, 'getRecipeById');
        // SEEDED, so nothing suspends: the viewer is the only thing left to wait for.
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
        queryClient.setQueryData(
            recipeQueries(client).detail('rec_1').queryKey,
            makeRecipeDetail({ id: 'rec_1', ownerId: OWNER_ID, status: RecipeStatus.DRAFT, steps: FOUR }),
        );
        const view = renderWithRecipeClient(screenOf(), client, { queryClient });
        await act(async () => undefined);

        expect(read).not.toHaveBeenCalled();
        expect(onEdit).not.toHaveBeenCalled();
        expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('true');
        expect(screen.queryByText('Heat the oil.')).toBeNull();
        expect(screen.queryByText(commonMessages.en.recipeUnavailable)).toBeNull();

        // Positive control: once the viewer is known the same draft IS decided, so the asserts above are not vacuous.
        vi.mocked(useSessionClaims).mockReturnValue({ external_id: OWNER_ID });
        useUserProfileMock.mockReturnValue(settledProfile);
        view.rerender(screenOf());

        await waitFor(() => expect(onEdit).toHaveBeenCalledTimes(1));
    });
});

describe('CookingModeScreen: a cook on a step is not moved by a later read', () => {
    it.each([
        ['a 404', () => Promise.reject(new NotFoundError('Recipe not found'))],
        ['another failure', () => Promise.reject(new Error('network down'))],
        [
            'a draft',
            () =>
                Promise.resolve(
                    makeRecipeDetail({ id: 'rec_1', ownerId: OWNER_ID, status: RecipeStatus.DRAFT, steps: FOUR }),
                ),
        ],
        [
            'blank steps',
            () =>
                Promise.resolve(
                    makeRecipeDetail({
                        id: 'rec_1',
                        ownerId: OWNER_ID,
                        status: RecipeStatus.PUBLISHED,
                        steps: [{ stepNumber: 1, instruction: ' ' }],
                    }),
                ),
        ],
    ])('stays on step 3 with no notice when a refetch returns %s, and Finish reaches Done', async (_name, next) => {
        const { read, queryClient } = await cookingOnStepThree();
        read.mockImplementation(next);

        // One macrotask: TanStack delivers its notifications on setTimeout(0), which a microtask flush does not reach.
        await act(async () => {
            await queryClient.refetchQueries();
            await new Promise((resolve) => setTimeout(resolve, 0));
        });

        expect(screen.getByText(stepOf(3, 4))).toBeTruthy();
        expect(screen.queryByRole('alert')).toBeNull();
        expect(onEdit).not.toHaveBeenCalled();

        fireEvent.click(nextStep());
        await screen.findByText(stepOf(4, 4));
        fireEvent.click(nextStep());
        expect(await screen.findByRole('heading', { name: 'All 4 steps done' })).toBeTruthy();
    });

    it('never draws the loading frame while a background fetch is in flight', async () => {
        const { read, queryClient } = await cookingOnStepThree();
        read.mockImplementation(() => new Promise(() => undefined));

        await act(async () => {
            void queryClient.refetchQueries();
            // One macrotask: TanStack delivers its notifications on setTimeout(0), which a microtask flush does not reach.
            await new Promise((resolve) => setTimeout(resolve, 0));
        });

        // The fetch really is in flight, so the asserts below are about a background fetch and not an idle screen.
        expect(queryClient.isFetching()).toBe(1);
        expect(screen.getByRole('main').getAttribute('aria-busy')).not.toBe('true');
        expect(screen.getByText(stepOf(3, 4))).toBeTruthy();
    });

    // R-15 and po P10: a cook on a step is held through a bad refetch, but LEAVING ends that. Opening the cook screen
    // again on the SAME cache must show what the read says now, never the recipe the cache still holds from before.
    it.each([
        [
            'a 404 as gone',
            () => Promise.reject(new NotFoundError('Recipe not found')),
            commonMessages.en.recipeUnavailable,
        ],
        [
            'blank steps as no steps',
            () =>
                Promise.resolve(
                    makeRecipeDetail({
                        id: 'rec_1',
                        ownerId: OWNER_ID,
                        status: RecipeStatus.PUBLISHED,
                        steps: [{ stepNumber: 1, instruction: ' ' }],
                    }),
                ),
            'This recipe has no steps yet',
        ],
    ])('opens again, after leaving, on %s', async (_name, next, copy) => {
        const { client, read, queryClient } = await cookingOnStepThree();
        read.mockImplementation(next);
        await act(async () => {
            await queryClient.refetchQueries();
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(screen.getByText(stepOf(3, 4))).toBeTruthy();

        cleanup();
        renderWithRecipeClient(screenOf(), client, { queryClient });

        expect(await screen.findByText(copy)).toBeTruthy();
        expect(screen.queryByText(stepOf(1, 4))).toBeNull();
    });

    // Staff S43: only a 404 is a fact about the recipe. Any other failed refetch is a fact about the moment, so a cook
    // who leaves and comes back (offline in the kitchen, a 5xx) still opens the recipe the cache holds.
    it('opens again, after leaving, on the cached recipe when the last refetch failed for another reason', async () => {
        const { client, read, queryClient } = await cookingOnStepThree();
        read.mockRejectedValue(new Error('network down'));
        await act(async () => {
            await queryClient.refetchQueries();
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(screen.getByText(stepOf(3, 4))).toBeTruthy();

        cleanup();
        renderWithRecipeClient(screenOf(), client, { queryClient });

        expect(await screen.findByText(stepOf(1, 4))).toBeTruthy();
        expect(screen.queryByText('We couldn’t open this recipe')).toBeNull();
    });

    it('ends the session when the cook changes', async () => {
        const { rerender } = await cookingOnStepThree();
        fireEvent.click(nextStep());
        await screen.findByText(stepOf(4, 4));
        fireEvent.click(nextStep());
        await screen.findByRole('heading', { name: 'All 4 steps done' });
        vi.mocked(useSessionClaims).mockReturnValue({ external_id: 'usr_other' });

        // The same kept store, and Finish removed its entry: only a screen built again shows step 1.
        rerender(screenOf());

        expect(await screen.findByText(stepOf(1, 4))).toBeTruthy();
        expect(screen.queryByRole('heading', { name: 'All 4 steps done' })).toBeNull();
    });
});

/** A layout handler, as react-native-web keeps it on a View's node. */
const isLayoutHandler = (value: unknown): value is (event: unknown) => void => typeof value === 'function';

/** Fires the foot's layout the way the native host does: react-native-web keeps the handler on the foot's View. */
function layOutFoot(height: number): void {
    const foot = screen.getByTestId('cooking-foot').parentElement;

    const handler: unknown = foot === null ? undefined : Reflect.get(foot, '__reactLayoutHandler');

    if (!isLayoutHandler(handler)) {
        throw new Error('The foot carries no layout handler.');
    }

    act(() => {
        handler({ nativeEvent: { layout: { x: 0, y: 0, width: 390, height } } });
    });
}

describe('CookingModeScreen: the foot', () => {
    it('reports its height under the route key it is given, and clears the report when the screen goes', async () => {
        const report = vi.fn();
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'getRecipeById').mockResolvedValue(published());
        const view = renderWithRecipeClient(
            <ReportPageFootContext value={report}>{screenOf()}</ReportPageFootContext>,
            client,
        );
        await screen.findByText(stepOf(1, 4));
        layOutFoot(118);

        expect(report).toHaveBeenCalledWith({ routeKey: 'cook-route', height: 118 });

        view.unmount();

        expect(report).toHaveBeenCalledWith({ routeKey: 'cook-route', height: 0 });
    });
});
