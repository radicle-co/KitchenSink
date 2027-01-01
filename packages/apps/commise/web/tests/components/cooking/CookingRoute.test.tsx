/**
 * The web cook route's client adapter (`/[locale]/recipes/[id]/cook`, plan 0002 T3; decisions/0019, 0029).
 *
 * Over the REAL recipe-service hooks and a network-guarded fake client (`createFakeRecipeServiceClient`), with only the
 * router, the Clerk session and the profile read mocked, as RecipeDetailContainer's tests do. It pins:
 * - the failed-server-prefetch path every mocked Playwright run takes: the server HTML is the loading frame, never the
 *   route's error boundary, and after hydration the browser's own read draws the cooking screen (decisions/0019);
 * - the cook-link outcomes on that same client path: an owner's draft REPLACES to the editor and no recipe text is
 *   ever painted before it (po's condition, decisions/0029); another cook's draft and a 404 are S32; a failure is S29;
 * - no decision while the viewer is unknown.
 */
import { LocaleProvider } from '@commise/i18n/react';
import { makeCookingWrapper } from '@commise/features-cooking/testing/web';
import { RecipeStatus, RecipeVisibility } from '@kitchensink/recipe-core';
import { NotFoundError, recipeQueries } from '@kitchensink/recipe-service-client';
import { RecipeServiceProvider } from '@kitchensink/recipe-service-client/hooks';
import { createFakeRecipeServiceClient } from '@kitchensink/recipe-service-client/testing';
import { SyncProvider, useSyncQueue } from '@commise/query/sync';
import { renderWithRecipeClient } from '@commise/test-utils';
import { createMemoryOutboxStore } from '@kitchensink/sync';
import { SnackbarHost } from '@commise/ui/snackbar';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commonMessages } from '@commise/features-core/common';

import { CookingRoute } from '@/app/[locale]/recipes/[id]/cook/CookingRoute';

import { makeRecipeDetail } from '../recipes/__fixtures__/recipeFixtures';

/** The route under the providers the app root mounts: the cook's ticks, the session's timer and the snackbar host. */
const { Wrapper: CookingProviders } = makeCookingWrapper();

function CookingRouteWithMarks(): ReactNode {
    return (
        <CookingProviders>
            <CookingRoute id="rec_1" />
        </CookingProviders>
    );
}

const { useAuthMock, useUserProfileMock, replaceMock, pushMock } = vi.hoisted(() => ({
    useAuthMock: vi.fn(),
    useUserProfileMock: vi.fn(),
    replaceMock: vi.fn(),
    pushMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
    useParams: () => ({ locale: 'en-US', id: 'rec_1' }),
    useRouter: () => ({ replace: replaceMock, push: pushMock }),
}));
vi.mock('@clerk/nextjs', () => ({ useAuth: useAuthMock }));
vi.mock('@/hooks/useUserProfile', () => ({ useUserProfile: useUserProfileMock }));

/** The place line: the app writes a no-break space between its words, so a plain-space string never matches. */
const stepOf = (current: number, total: number): RegExp => new RegExp(`^Step\\s${current}\\sof\\s${total}$`, 'u');

const OWNER_ID = 'usr_1';
const STEP_TEXT = 'Heat 1.5 tbsp. oil.';
const STEPS = [
    { stepNumber: 1, instruction: `${STEP_TEXT} Add the onion.` },
    { stepNumber: 2, instruction: 'Roast for 40 min.' },
];
const settledProfile = { status: 'success', isLoading: false, data: { user: { id: 'usr_profile' } } };

/** Every text the container held while the test ran, so a flash of recipe text cannot hide between assertions. */
function recordTexts(): { readonly seen: string[]; readonly stop: () => void } {
    const seen: string[] = [];
    const observer = new MutationObserver(() => seen.push(document.body.textContent ?? ''));
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });

    return { seen, stop: () => observer.disconnect() };
}

beforeEach(() => {
    useAuthMock.mockReturnValue({ sessionClaims: { external_id: OWNER_ID } });
    useUserProfileMock.mockReturnValue(settledProfile);
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.clearAllMocks();
});

describe('CookingRoute: a failed server prefetch falls through to the browser read (decisions/0019)', () => {
    function page(client: ReturnType<typeof createFakeRecipeServiceClient>, queryClient: QueryClient): ReactNode {
        return (
            <LocaleProvider locale="en-US">
                <QueryClientProvider client={queryClient}>
                    <RecipeServiceProvider client={client}>
                        <CookingRouteWithMarks />
                    </RecipeServiceProvider>
                </QueryClientProvider>
            </LocaleProvider>
        );
    }

    // The cook's kept step is on their device, so the server draws no step: the browser draws the kept one, from the
    // prefetched recipe.
    it('ships the loading frame in the server HTML of a prefetched recipe, and the browser draws the step without reading', async () => {
        const client = createFakeRecipeServiceClient();
        const read = vi.spyOn(client, 'getRecipeById');
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
        queryClient.setQueryData(
            recipeQueries(client).detail('rec_1').queryKey,
            makeRecipeDetail({ id: 'rec_1', ownerId: OWNER_ID, status: RecipeStatus.PUBLISHED, steps: STEPS }),
        );

        const html = renderToString(page(client, queryClient));

        expect(html).toContain('id="cooking-surface"');
        expect(html).toContain('aria-busy="true"');
        expect(html).not.toContain(STEP_TEXT);

        render(page(client, queryClient));

        expect(await screen.findByText(stepOf(1, 2))).toBeInTheDocument();
        expect(read).not.toHaveBeenCalled();
    });

    it('ships the loading frame, not the error, and reads nothing on the server', () => {
        const client = createFakeRecipeServiceClient();
        const read = vi.spyOn(client, 'getRecipeById');

        const html = renderToString(page(client, new QueryClient({ defaultOptions: { queries: { retry: false } } })));

        expect(html).toContain('Step –');
        expect(html).toContain('aria-busy="true"');
        expect(html).not.toContain('We couldn’t open this recipe');
        expect(read).not.toHaveBeenCalled();
    });

    it('draws the cooking screen from the browser read after hydration, with no recoverable error', async () => {
        const client = createFakeRecipeServiceClient();
        const read = vi
            .spyOn(client, 'getRecipeById')
            .mockResolvedValue(
                makeRecipeDetail({ id: 'rec_1', ownerId: OWNER_ID, status: RecipeStatus.PUBLISHED, steps: STEPS }),
            );
        const empty = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const container = document.createElement('div');
        container.innerHTML = renderToString(page(client, empty()));
        document.body.append(container);
        const onRecoverableError = vi.fn();

        let root: ReturnType<typeof hydrateRoot> | undefined;
        await act(async () => {
            root = hydrateRoot(container, page(client, empty()), { onRecoverableError });
        });

        await waitFor(() => expect(container.textContent).toMatch(/Step\s1\sof\s2/u));
        expect(container.textContent).toContain(STEP_TEXT);
        expect(read).toHaveBeenCalledTimes(1);
        expect(onRecoverableError).not.toHaveBeenCalled();
        await act(async () => root?.unmount());
        container.remove();
    });
});

describe('CookingRoute: where the link goes (R-2, decisions/0029)', () => {
    /** Mount the route on a recipe, returning the read so a test can wait for it. */
    function open(recipe: Parameters<typeof makeRecipeDetail>[0]) {
        const client = createFakeRecipeServiceClient();
        const read = vi
            .spyOn(client, 'getRecipeById')
            .mockResolvedValue(makeRecipeDetail({ id: 'rec_1', ownerId: OWNER_ID, ...recipe }));
        renderWithRecipeClient(<CookingRouteWithMarks />, client);

        return read;
    }

    it('cooks a published recipe', async () => {
        open({ status: RecipeStatus.PUBLISHED, steps: STEPS });

        expect(await screen.findByText(stepOf(1, 2))).toBeInTheDocument();
        expect(replaceMock).not.toHaveBeenCalled();
    });

    it('replaces an owner’s draft link with the editor, painting no recipe text before it', async () => {
        const texts = recordTexts();
        open({ status: RecipeStatus.DRAFT, steps: STEPS, title: 'Secret draft' });

        await waitFor(() => {
            expect(replaceMock).toHaveBeenCalledWith('/en-US/recipes/rec_1/edit');
        });
        texts.stop();

        expect(pushMock).not.toHaveBeenCalled();

        for (const text of [...texts.seen, document.body.textContent ?? '']) {
            expect(text).not.toContain(STEP_TEXT);
            expect(text).not.toContain('Secret draft');
        }
    });

    it('shows another cook’s draft as not available, and never why', async () => {
        useAuthMock.mockReturnValue({ sessionClaims: { external_id: 'usr_other' } });
        open({ status: RecipeStatus.DRAFT, steps: STEPS, visibility: RecipeVisibility.PUBLIC });

        expect(await screen.findByText(commonMessages.en.recipeUnavailable)).toBeInTheDocument();
        expect(replaceMock).not.toHaveBeenCalled();
    });

    it('shows a recipe with no steps as S30, with Edit recipe for its owner', async () => {
        open({ status: RecipeStatus.PUBLISHED, steps: [{ stepNumber: 1, instruction: ' ' }] });

        expect(await screen.findByText('This recipe has no steps yet')).toBeInTheDocument();
        await userEvent.setup().click(screen.getByRole('button', { name: 'Edit recipe' }));
        expect(replaceMock).toHaveBeenCalledWith('/en-US/recipes/rec_1/edit');
    });

    it('decides nothing while the viewer is unknown, and paints only the loading frame', async () => {
        useAuthMock.mockReturnValue({ sessionClaims: {} });
        useUserProfileMock.mockReturnValue({ status: 'pending', isLoading: true, data: undefined });
        const client = createFakeRecipeServiceClient();
        const read = vi.spyOn(client, 'getRecipeById');
        // The detail is SEEDED, so nothing suspends: the settled subtree is committed on the first render and the
        // viewer is the only thing left to wait for. An unseeded read would still be suspended when the asserts run.
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
        queryClient.setQueryData(
            recipeQueries(client).detail('rec_1').queryKey,
            makeRecipeDetail({ id: 'rec_1', ownerId: OWNER_ID, status: RecipeStatus.DRAFT, steps: STEPS }),
        );
        // A function, so the rerender passes a NEW element: React skips an identical one.
        const route = () => (
            <LocaleProvider locale="en-US">
                <QueryClientProvider client={queryClient}>
                    <RecipeServiceProvider client={client}>
                        <CookingRouteWithMarks />
                    </RecipeServiceProvider>
                </QueryClientProvider>
            </LocaleProvider>
        );
        const texts = recordTexts();
        const { rerender } = render(route());
        await act(async () => undefined);
        texts.stop();

        expect(read).not.toHaveBeenCalled();
        expect(replaceMock).not.toHaveBeenCalled();
        expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('true');
        expect(screen.queryByText(commonMessages.en.recipeUnavailable)).not.toBeInTheDocument();

        for (const text of texts.seen) {
            expect(text).not.toContain(STEP_TEXT);
        }

        // Positive control: once the viewer is known the same draft IS decided, so the asserts above are not vacuous.
        useAuthMock.mockReturnValue({ sessionClaims: { external_id: OWNER_ID } });
        useUserProfileMock.mockReturnValue(settledProfile);
        rerender(route());

        await waitFor(() => {
            expect(replaceMock).toHaveBeenCalledWith('/en-US/recipes/rec_1/edit');
        });
    });

    it('shows a 404 as S32, with Go to Home', async () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'getRecipeById').mockRejectedValue(new NotFoundError('Recipe not found'));
        renderWithRecipeClient(<CookingRouteWithMarks />, client);

        expect(await screen.findByText(commonMessages.en.recipeUnavailable)).toBeInTheDocument();
        await userEvent.setup().click(screen.getByRole('button', { name: 'Go to Home' }));
        expect(replaceMock).toHaveBeenCalledWith('/en-US');
    });

    it('shows another failure as S29, whose Try again reads again', async () => {
        const client = createFakeRecipeServiceClient();
        const read = vi.spyOn(client, 'getRecipeById').mockRejectedValue(new Error('network down'));
        renderWithRecipeClient(<CookingRouteWithMarks />, client);

        expect(await screen.findByText('We couldn’t open this recipe')).toBeInTheDocument();
        read.mockResolvedValue(
            makeRecipeDetail({ id: 'rec_1', ownerId: OWNER_ID, status: RecipeStatus.PUBLISHED, steps: STEPS }),
        );
        await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));

        expect(await screen.findByText(stepOf(1, 2))).toBeInTheDocument();
    });

    it('leaves to the recipe page by route, never by history', async () => {
        open({ status: RecipeStatus.PUBLISHED, steps: STEPS });

        await userEvent.setup().click(await screen.findByRole('button', { name: 'Exit cooking mode' }));

        expect(replaceMock).toHaveBeenCalledWith('/en-US/recipes/rec_1');
    });
});

/**
 * S20 and R-15 (qse item 11): a cook who is on a step stays on it. A focus or app-active refetch that returns a missing
 * recipe, a draft or blank steps changes nothing the cook sees, and a background fetch never draws the loading frame.
 * Only leaving and opening again, or another cook, reads the new answer.
 */
describe('CookingRoute: a cook on a step is not moved by a later read', () => {
    const FOUR = [
        { stepNumber: 1, instruction: 'Heat the oil.' },
        { stepNumber: 2, instruction: 'Add the onion.' },
        { stepNumber: 3, instruction: 'Roast for 40 min.' },
        { stepNumber: 4, instruction: 'Rest.' },
    ];
    const published = () =>
        makeRecipeDetail({ id: 'rec_1', ownerId: OWNER_ID, status: RecipeStatus.PUBLISHED, steps: FOUR });
    const nextStep = () => screen.getByRole('button', { name: /^(Next step|Finish)/u });

    /** Mount on a published recipe and walk to step 3, with the client and cache kept to refetch through. */
    async function cookingOnStepThree() {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        const read = vi.spyOn(client, 'getRecipeById').mockResolvedValue(published());
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const view = renderWithRecipeClient(<CookingRouteWithMarks />, client, { queryClient });
        await screen.findByText(stepOf(1, 4));
        await user.click(nextStep());
        await screen.findByText(stepOf(2, 4));
        await user.click(nextStep());
        expect(await screen.findByText(stepOf(3, 4))).toBeInTheDocument();

        return { user, client, read, queryClient, rerender: view.rerender };
    }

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
    ])(
        'stays on step 3 with no notice when a refetch returns %s, and Finish still reaches Done',
        async (_name, next) => {
            const { user, read, queryClient } = await cookingOnStepThree();
            read.mockImplementation(next);

            // One macrotask: TanStack delivers its notifications on setTimeout(0), which a microtask flush does not reach.
            await act(async () => {
                await queryClient.refetchQueries();
                await new Promise((resolve) => setTimeout(resolve, 0));
            });

            expect(screen.getByText(stepOf(3, 4))).toBeInTheDocument();
            expect(screen.queryByRole('alert')).not.toBeInTheDocument();
            expect(replaceMock).not.toHaveBeenCalled();

            await user.click(nextStep());
            await user.click(nextStep());
            expect(screen.getByRole('heading', { level: 1, name: 'All 4 steps done' })).toBeInTheDocument();
        },
    );

    it('never draws the loading frame while a background fetch is in flight', async () => {
        const { read, queryClient } = await cookingOnStepThree();
        let settle: (() => void) | undefined;
        read.mockImplementation(
            () =>
                new Promise((resolve) => {
                    settle = () => resolve(published());
                }),
        );

        await act(async () => {
            void queryClient.refetchQueries();
            // One macrotask: TanStack delivers its notifications on setTimeout(0), which a microtask flush does not reach.
            await new Promise((resolve) => setTimeout(resolve, 0));
        });

        // The fetch really is in flight, so the asserts below are about a background fetch and not an idle screen.
        expect(queryClient.isFetching()).toBe(1);
        expect(screen.getByRole('main').getAttribute('aria-busy')).not.toBe('true');
        expect(screen.getByText(stepOf(3, 4))).toBeInTheDocument();

        await act(async () => {
            settle?.();
        });
    });

    // Another cook is another session. The kept store is the same one here and Finish removed its entry, so only a screen
    // built again shows step 1: without that, the next cook would get the last cook's Done.
    const finishFromStepThree = async (user: ReturnType<typeof userEvent.setup>): Promise<void> => {
        await user.click(nextStep());
        await screen.findByText(stepOf(4, 4));
        await user.click(nextStep());
        await screen.findByRole('heading', { level: 1, name: 'All 4 steps done' });
    };

    it('ends the session when the cook changes', async () => {
        const { user, rerender } = await cookingOnStepThree();
        await finishFromStepThree(user);
        useAuthMock.mockReturnValue({ sessionClaims: { external_id: 'usr_other' } });

        rerender(<CookingRouteWithMarks />);

        expect(await screen.findByText(stepOf(1, 4))).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'All 4 steps done' })).not.toBeInTheDocument();
    });

    // B-1: with no claim the profile decides who is cooking, so a change of profile id is a change of cook too.
    it('ends the session when the profile id changes and there is no claim', async () => {
        useAuthMock.mockReturnValue({ sessionClaims: {} });
        useUserProfileMock.mockReturnValue({ status: 'success', isLoading: false, data: { user: { id: 'usr_1' } } });
        const { user, rerender } = await cookingOnStepThree();
        await finishFromStepThree(user);
        useUserProfileMock.mockReturnValue({ status: 'success', isLoading: false, data: { user: { id: 'usr_2' } } });

        rerender(<CookingRouteWithMarks />);

        expect(await screen.findByText(stepOf(1, 4))).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'All 4 steps done' })).not.toBeInTheDocument();
    });

    // B-1: a claim that arrives after the profile names the same cook, so a cook on a step stays on it.
    it('keeps the session when the claim arrives after the profile and names the same cook', async () => {
        useAuthMock.mockReturnValue({ sessionClaims: {} });
        useUserProfileMock.mockReturnValue({ status: 'success', isLoading: false, data: { user: { id: OWNER_ID } } });
        const { rerender } = await cookingOnStepThree();
        useAuthMock.mockReturnValue({ sessionClaims: { external_id: OWNER_ID } });

        rerender(<CookingRouteWithMarks />);

        expect(screen.getByText(stepOf(3, 4))).toBeInTheDocument();
    });

    // R-15 and po P10: a cook on a step is held through a bad refetch, but LEAVING ends that. Opening the cook link
    // again on the SAME cache (the app's one QueryClient) must show what the read says now, never the recipe the cache
    // still holds from before.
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
        expect(screen.getByText(stepOf(3, 4))).toBeInTheDocument();

        cleanup();
        renderWithRecipeClient(<CookingRouteWithMarks />, client, { queryClient });

        expect(await screen.findByText(copy)).toBeInTheDocument();
        expect(screen.queryByText(stepOf(1, 4))).not.toBeInTheDocument();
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
        expect(screen.getByText(stepOf(3, 4))).toBeInTheDocument();

        cleanup();
        renderWithRecipeClient(<CookingRouteWithMarks />, client, { queryClient });

        expect(await screen.findByText(stepOf(1, 4))).toBeInTheDocument();
        expect(screen.queryByText('We couldn’t open this recipe')).not.toBeInTheDocument();
    });
});

describe('CookingRoute: the offline notice', () => {
    const OFFLINE = 'You’re offline';

    function cooking(preload: boolean): ReactNode {
        const client = createFakeRecipeServiceClient();
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });

        if (preload) {
            queryClient.setQueryData(
                recipeQueries(client).detail('rec_1').queryKey,
                makeRecipeDetail({ id: 'rec_1', ownerId: OWNER_ID, status: RecipeStatus.PUBLISHED, steps: STEPS }),
            );
        } else {
            vi.spyOn(client, 'getRecipeById').mockReturnValue(new Promise(() => undefined));
        }

        return (
            <LocaleProvider locale="en-US">
                <QueryClientProvider client={queryClient}>
                    <RecipeServiceProvider client={client}>
                        <CookingRouteWithMarks />
                    </RecipeServiceProvider>
                </QueryClientProvider>
            </LocaleProvider>
        );
    }

    afterEach(() => {
        act(() => {
            onlineManager.setOnline(true);
        });
    });

    it('shows exactly one notice, title only, above the top bar of a settled step', async () => {
        act(() => {
            onlineManager.setOnline(false);
        });
        render(cooking(true));

        await screen.findByText(stepOf(1, 2));
        const exit = screen.getByRole('button', { name: 'Exit cooking mode' });
        const notices = screen.getAllByText(OFFLINE);

        expect(notices).toHaveLength(1);
        expect(screen.getByRole('main').contains(notices[0] ?? null)).toBe(true);
        expect(notices[0]?.compareDocumentPosition(exit)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        expect(screen.getByRole('status', { name: 'Sync status' }).textContent).toBe(OFFLINE);
    });

    it('shows it on the loading frame too, so the cook is told before the recipe arrives', () => {
        act(() => {
            onlineManager.setOnline(false);
        });
        render(cooking(false));

        expect(screen.getAllByText(OFFLINE)).toHaveLength(1);
        expect(screen.getByText('Step –')).toBeTruthy();
    });

    it('draws no notice element while online', async () => {
        render(cooking(true));

        await screen.findByRole('button', { name: 'Exit cooking mode' });

        expect(screen.queryByText(OFFLINE)).toBeNull();
    });

    describe('under an open window', () => {
        /** The notice's own text node, found by its wording; its region has no role while a window is open. */
        const noticeText = (): HTMLElement => screen.getByText(OFFLINE, { selector: 'p' });

        /** The polite live regions inside the open dialog that hold the title. */
        const spokenInDialog = (): HTMLElement[] =>
            within(screen.getByRole('dialog'))
                .getAllByRole('status', { hidden: true })
                .filter((region) => region.textContent === OFFLINE);

        // A phone: where the ingredients stand beside the step, there is no button to open them.
        afterEach(() => {
            vi.unstubAllGlobals();
        });

        async function openIngredients(): Promise<void> {
            vi.stubGlobal('innerWidth', 390);
            render(<SnackbarHost>{cooking(true)}</SnackbarHost>);
            await userEvent.click(await screen.findByRole('button', { name: 'Ingredients' }));
            await screen.findByRole('dialog');
        }

        it("⛔ speaks the title once inside the window, and the page notice is out of the reader's way", async () => {
            await openIngredients();

            act(() => {
                onlineManager.setOnline(false);
            });

            // Kills: no announcement mounted in the route (the window says nothing and the page is hidden from the
            // reader), and one mounted above the route's windows.
            expect(spokenInDialog()).toHaveLength(1);
            // Kills: the notice still a status region (it would speak as well, or in the screen readers that read a
            // live region under `aria-hidden`), and a notice that is not hidden from the reader by the dialog.
            expect(screen.queryByRole('status', { name: 'Sync status', hidden: true })).toBeNull();
            expect(noticeText().closest('[aria-hidden="true"]')).not.toBeNull();
            expect(noticeText().closest('div.px-4')?.hasAttribute('aria-live')).toBe(false);
        });

        it('speaks nothing for an offline notice that was already up when the window opened', async () => {
            act(() => {
                onlineManager.setOnline(false);
            });
            await openIngredients();

            // Kills: speaking on a window becoming the top one.
            expect(within(screen.getByRole('dialog')).getAllByRole('status', { hidden: true })).toSatisfy(
                (regions: HTMLElement[]) => regions.every((region) => region.textContent === ''),
            );
        });

        it('gives the notice its role back once the window has closed, over the same text', async () => {
            await openIngredients();
            act(() => {
                onlineManager.setOnline(false);
            });
            await userEvent.click(screen.getByRole('button', { name: 'Close ingredients' }));

            // Kills: a notice that stays quiet after the window closed.
            expect(await screen.findByRole('status', { name: 'Sync status' })).toHaveTextContent(OFFLINE);
        });
    });

    it('⛔ says nothing of syncing in cooking mode when it reconnects with a write still going out', async () => {
        // One write is pending and its send never resolves, so reconnecting leaves it syncing: the app form would say
        // "Back online" and "Syncing 1 change…" for it, and cooking mode says neither.
        const send = vi.fn(() => new Promise<never>(() => undefined));

        const Writer = (): ReactNode => {
            const queue = useSyncQueue();

            return (
                <button
                    type="button"
                    onClick={() => {
                        void queue.submit({
                            entity: 'recipe',
                            intentKind: 'update',
                            localId: 'r1',
                            dependsOn: [],
                            payload: {},
                        });
                    }}
                >
                    save a change
                </button>
            );
        };

        act(() => {
            onlineManager.setOnline(false);
        });
        render(
            <SyncProvider subject="user_a" send={send} store={createMemoryOutboxStore()}>
                {cooking(true)}
                <Writer />
            </SyncProvider>,
        );
        await screen.findByRole('button', { name: 'Exit cooking mode' });
        await userEvent.click(screen.getByRole('button', { name: 'save a change' }));

        await act(async () => {
            onlineManager.setOnline(true);
        });

        await waitFor(() => {
            expect(send).toHaveBeenCalled();
        });
        expect(screen.queryByText(OFFLINE)).toBeNull();
        expect(screen.queryByText('Back online')).toBeNull();
        expect(screen.queryByText(/Syncing/u)).toBeNull();
    });
});
