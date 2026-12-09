/**
 * Component tests for CollectionDetailContainer (T072 web collection-detail wiring; slice 5 of the UI overhaul,
 * `docs/design/uiOverhaul/buildSpec.md` §5.2, §5.3). Covers every state the container renders — loading, ready, generic
 * error (with retry), a distinct not-found — and the wired flows: a removal that hides the row and commits when its Undo
 * snackbar times out; a visibility change at once, with Undo, and the Pro sheet; rename in the sheet; delete in its
 * dialog; Save a copy; and the add-recipes picker, whose toggles save at once and whose Done says what changed.
 *
 * The container mounts through the REAL query/mutation hooks over a real, network-guarded `RecipeServiceClient`
 * (`createFakeRecipeServiceClient`), stubbed per test with type-checked `vi.spyOn(client, '<method>')`. The Next router
 * stays mocked — routing is not part of the recipe-service hooks seam. The app's one `SnackbarHost` is mounted around it,
 * as the shell does.
 *
 * ⚠️ REWRITTEN for slice 5. The container used to compose a sidebar of actions (a Save-changes visibility toggle, Pull,
 * Clone), a bespoke "Remove" button per row and a rename PAGE; a ⋯ menu, an Undo snackbar and a sheet replace them. The
 * loading, error, not-found, server-render, background-refresh and remount-scrub cases are kept; the pull machine is
 * covered by `useCollectionPull.test.tsx` and its guard test.
 *
 * Pinned back bar (`docs/design/uiRefreshWorkshop5/pinnedBackBar.md` §5, §6): the loading and settled states each sit in
 * the `PushedPageFrame`, so below 840 Back is in the bar and from 840 it is the header's eyebrow. jsdom applies no
 * stylesheet, so both copies are in its tree and the breakpoint is asserted through the classes that carry it; a browser
 * shows exactly one at each width (`tests/e2e/collections.spec.ts`). The error and not-found states have no header, so they
 * keep the notice's own Back and draw no bar.
 */
import { LocaleProvider } from '@commise/i18n/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SnackbarHost } from '@commise/ui/snackbar';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expectOneBackInBarAndOneInHeader } from '@commise/test-utils';
import { NotFoundError } from '@kitchensink/recipe-service-client';
import { RecipeServiceProvider, recipeServiceKeys } from '@kitchensink/recipe-service-client/hooks';
import { createFakeRecipeServiceClient } from '@kitchensink/recipe-service-client/testing';
import type { RecipeServiceClient } from '@kitchensink/recipe-service-client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CollectionDetailContainer } from '@/components/recipes/CollectionDetailContainer';

import { makeCollectionWithRecipes } from './__fixtures__/collectionFixtures';
import { renderWithSnackbar } from './__fixtures__/renderCollectionDetail';
import { makePublicRecipe } from './__fixtures__/recipeFixtures';

const { pushMock, useAuthMock, useUserProfileMock, useRecipeViewSettingMock } = vi.hoisted(() => ({
    pushMock: vi.fn(),
    useAuthMock: vi.fn(),
    useUserProfileMock: vi.fn(),
    useRecipeViewSettingMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
    useRouter: () => ({ push: pushMock }),
}));

vi.mock('@clerk/nextjs', () => ({
    useAuth: useAuthMock,
}));

vi.mock('@/hooks/useUserProfile', () => ({
    useUserProfile: useUserProfileMock,
}));

// The grid/list choice is an account setting (ADR-0059). The shared hook has its own tests over a real cache; here the
// container is shown what each state of it draws.
vi.mock('@/hooks/useRecipeViewSetting', () => ({
    useRecipeViewSetting: useRecipeViewSettingMock,
}));

/** Build a settled profile-query stub carrying only the paid-feature state the visibility gate reads. */
function profileWith(paidFeatures: 'granted' | 'upsell' | 'hidden') {
    return { status: 'success', data: { account: { paidFeatures } } };
}

beforeEach(() => {
    // Signed-in viewer whose paid features are granted by default (Private works unless a test overrides it).
    useAuthMock.mockReturnValue({ sessionClaims: { external_id: 'usr_1' } });
    useUserProfileMock.mockReturnValue(profileWith('granted'));
    useRecipeViewSettingMock.mockReturnValue({ viewChoice: undefined, chooseView: vi.fn(), saveFailed: false });
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.clearAllMocks();
});

/** A fake client whose `getCollectionById` resolves to the given collection-with-recipes. */
function clientSeededWith(collection: ReturnType<typeof makeCollectionWithRecipes>): RecipeServiceClient {
    const client = createFakeRecipeServiceClient();
    vi.spyOn(client, 'getCollectionById').mockResolvedValue(collection);

    return client;
}

/** A copy of another collection, with its source-provenance fields populated (drives the copy line and Pull updates). */
function makeClonedCollection(overrides: Partial<ReturnType<typeof makeCollectionWithRecipes>> = {}) {
    return makeCollectionWithRecipes({
        id: 'col_9',
        sourceCollectionId: 'col_src',
        sourceCollectionName: 'Origin dinners',
        // The wire carries both halves of the source owner's byline (plan 2026-10-15-010 D7).
        sourceOwnerUsername: 'sourcechef',
        sourceOwnerDisplayName: 'Source Chef',
        ...overrides,
    });
}

/**
 * Whether a Radix dialog is OPEN at this instant. Radix keeps a closing dialog mounted for its exit (`Presence`) and flips
 * `data-state` at once, so "still in the document" would read a dialog that has already been told to close as open.
 */
const isOpen = (dialog: HTMLElement | null): boolean => dialog?.getAttribute('data-state') === 'open';

const openMenu = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
    await user.click(await screen.findByRole('button', { name: `More actions for ${name}` }));

    return within(await screen.findByRole('menu'));
};

describe('CollectionDetailContainer — states', () => {
    it('renders the loading state while the query is pending, with its label as the visible content', () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'getCollectionById').mockReturnValue(new Promise(() => {}));

        renderWithSnackbar(<CollectionDetailContainer id="col_1" locale="en-US" />, client);

        const status = screen.getByRole('status', { name: 'Loading collection…' });
        expect(status).toBeInTheDocument();
        // A status rendered EMPTY is zero-height and silent: the localized label must be the visible caption.
        expect(status).toHaveTextContent('Loading collection…');
    });

    it('renders the collection with its member recipes, as links, when it loads', async () => {
        const client = clientSeededWith(makeCollectionWithRecipes({ name: 'Weeknight dinners' }));

        renderWithSnackbar(<CollectionDetailContainer id="col_1" locale="en-US" />, client);

        expect(await screen.findByRole('heading', { level: 1, name: 'Weeknight dinners' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Weeknight Pasta' })).toHaveAttribute('href', '/en-US/recipes/rec_1');
        expect(screen.getByRole('link', { name: 'Sunday Roast' })).toBeInTheDocument();
        // The meta line and the list's own count both say it.
        expect(screen.getAllByText('2 recipes')).toHaveLength(2);
    });

    describe('the list/grid choice is an account setting', () => {
        it('CHOSEN: shows the view the account holds', async () => {
            useRecipeViewSettingMock.mockReturnValue({ viewChoice: 'grid', chooseView: vi.fn(), saveFailed: false });
            renderWithSnackbar(
                <CollectionDetailContainer id="col_1" locale="en-US" />,
                clientSeededWith(makeCollectionWithRecipes()),
            );

            expect(await screen.findByRole('radio', { name: 'Grid view' })).toBeChecked();
        });

        it('hands a choice to the setting, and never to a cookie', async () => {
            const chooseView = vi.fn();
            useRecipeViewSettingMock.mockReturnValue({ viewChoice: 'grid', chooseView, saveFailed: false });
            const user = userEvent.setup();
            renderWithSnackbar(
                <CollectionDetailContainer id="col_1" locale="en-US" />,
                clientSeededWith(makeCollectionWithRecipes()),
            );

            await user.click(await screen.findByRole('radio', { name: 'List view' }));

            expect(chooseView).toHaveBeenCalledWith('list');
            expect(document.cookie).not.toContain('recipes.viewMode');
        });

        it('FAILED: says the choice was not saved, in an alert', async () => {
            useRecipeViewSettingMock.mockReturnValue({ viewChoice: 'grid', chooseView: vi.fn(), saveFailed: true });
            renderWithSnackbar(
                <CollectionDetailContainer id="col_1" locale="en-US" />,
                clientSeededWith(makeCollectionWithRecipes()),
            );

            expect(await screen.findByText('We couldn’t save your view. Try choosing it again.')).toBeInTheDocument();
            expect(screen.getByRole('alert')).toHaveTextContent('We couldn’t save your view.');
        });

        it('FAILED: puts the notice after the header, as native does, so the heading comes first in reading order', async () => {
            useRecipeViewSettingMock.mockReturnValue({ viewChoice: 'grid', chooseView: vi.fn(), saveFailed: true });
            renderWithSnackbar(
                <CollectionDetailContainer id="col_1" locale="en-US" />,
                clientSeededWith(makeCollectionWithRecipes()),
            );
            const heading = await screen.findByRole('heading', { level: 1 });
            const notice = screen.getByText('We couldn’t save your view. Try choosing it again.');

            expect(heading.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        });

        it('SAVED: shows no alert', async () => {
            renderWithSnackbar(
                <CollectionDetailContainer id="col_1" locale="en-US" />,
                clientSeededWith(makeCollectionWithRecipes()),
            );

            await screen.findByRole('heading', { level: 1 });
            expect(screen.queryByText('We couldn’t save your view. Try choosing it again.')).not.toBeInTheDocument();
        });
    });

    it('navigates to a recipe when a member card is selected', async () => {
        const user = userEvent.setup();
        const client = clientSeededWith(makeCollectionWithRecipes());

        renderWithSnackbar(<CollectionDetailContainer id="col_1" locale="en-US" />, client);
        await user.click(await screen.findByRole('link', { name: 'Weeknight Pasta' }));

        expect(pushMock).toHaveBeenCalledWith('/en-US/recipes/rec_1');
    });

    it('goes back to the collections list', async () => {
        const user = userEvent.setup();
        const client = clientSeededWith(makeCollectionWithRecipes());

        renderWithSnackbar(<CollectionDetailContainer id="col_1" locale="en-US" />, client);
        await screen.findByRole('heading', { level: 1 });
        await user.click(expectOneBackInBarAndOneInHeader('Back to Collections').bar);

        expect(pushMock).toHaveBeenCalledWith('/en-US/collections');
    });

    describe('the pinned back bar', () => {
        it('settled: one Back in the bar (gone from 840) and the header’s eyebrow (hidden below it)', async () => {
            const client = clientSeededWith(makeCollectionWithRecipes({ name: 'Weeknight dinners' }));

            renderWithSnackbar(<CollectionDetailContainer id="col_1" locale="en-US" />, client);
            await screen.findByRole('heading', { level: 1, name: 'Weeknight dinners' });

            expectOneBackInBarAndOneInHeader('Back to Collections');
            expect(document.querySelectorAll('[data-condensed]')).toHaveLength(1);
        });

        it('settled: the bar is titled with the collection, and the ⋯ menu stays in the header, not the bar', async () => {
            const client = clientSeededWith(makeCollectionWithRecipes({ name: 'Weeknight dinners' }));

            renderWithSnackbar(<CollectionDetailContainer id="col_1" locale="en-US" />, client);
            await screen.findByRole('heading', { level: 1, name: 'Weeknight dinners' });
            const bar = document.querySelector('[data-condensed]') as HTMLElement;

            expect(bar.querySelector('p')?.textContent).toBe('Weeknight dinners');
            expect(within(bar).queryByRole('button', { name: /More actions/ })).toBeNull();
            expect(screen.getByRole('button', { name: 'More actions for Weeknight dinners' })).toBeInTheDocument();
        });

        it('settled: the bar watches the page’s own H1, so its title can show when the H1 passes under it', async () => {
            const watched: Element[] = [];
            vi.stubGlobal(
                'IntersectionObserver',
                class {
                    observe(target: Element): void {
                        watched.push(target);
                    }

                    disconnect(): void {}
                },
            );
            const client = clientSeededWith(makeCollectionWithRecipes({ name: 'Weeknight dinners' }));

            renderWithSnackbar(<CollectionDetailContainer id="col_1" locale="en-US" />, client);
            const heading = await screen.findByRole('heading', { level: 1, name: 'Weeknight dinners' });

            expect(watched).toContain(heading);
            vi.unstubAllGlobals();
        });

        it('loading: Back is in the bar and the bar is not titled, since the name is not known yet', () => {
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'getCollectionById').mockReturnValue(new Promise(() => {}));

            renderWithSnackbar(<CollectionDetailContainer id="col_1" locale="en-US" />, client);
            const bar = document.querySelector('[data-condensed]') as HTMLElement;

            expect(within(bar).getByRole('link', { name: 'Back to Collections', hidden: true })).toBeInTheDocument();
            expect(bar.querySelector('p')).toBeNull();
            expect(document.querySelectorAll('[data-condensed]')).toHaveLength(1);
        });

        // From 840 the bar is `display: none` and the state has no header, so without the eyebrow it would have no Back at all.
        // Below 840 the eyebrow is `display: none`, so the bar's Back stays the only one.
        it('⛔ loading: draws the header’s eyebrow Back too, for the widths where the bar is gone', () => {
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'getCollectionById').mockReturnValue(new Promise(() => {}));

            renderWithSnackbar(<CollectionDetailContainer id="col_1" locale="en-US" />, client);

            expectOneBackInBarAndOneInHeader('Back to Collections');
        });

        it('loading: Back goes to the list', async () => {
            const user = userEvent.setup();
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'getCollectionById').mockReturnValue(new Promise(() => {}));

            renderWithSnackbar(<CollectionDetailContainer id="col_1" locale="en-US" />, client);
            await user.click(expectOneBackInBarAndOneInHeader('Back to Collections').bar);

            expect(pushMock).toHaveBeenCalledWith('/en-US/collections');
        });

        // REWRITES "error: no bar, and the notice keeps its one Back" and its not-found twin. The failed read now sits in
        // the same frame as native's: the bar owns Back in every state, so a generic failure keeps Try again only, and a
        // missing collection keeps Back as its one action (`isNotFoundError`, decided by the container). The notice's
        // Back is the only allowed second element with that name.
        it('error: the bar and the eyebrow carry Back, and the notice keeps Try again only', async () => {
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'getCollectionById').mockRejectedValue(new Error('network down'));

            renderWithSnackbar(<CollectionDetailContainer id="col_1" locale="en-US" />, client);
            const alert = await screen.findByRole('alert');
            const bar = document.querySelector('[data-condensed]') as HTMLElement;

            expect(document.querySelectorAll('[data-condensed]')).toHaveLength(1);
            // Exactly two in the tree: the bar's (gone from 840) and the eyebrow (gone below it), so one is visible at any width.
            expectOneBackInBarAndOneInHeader('Back to Collections');
            expect(within(bar).getByRole('link', { name: 'Back to Collections', hidden: true })).toBeInTheDocument();
            expect(within(alert).queryByRole('link', { hidden: true })).toBeNull();
            expect(within(alert).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
        });

        it('not found: the bar’s Back AND the notice’s one action, the only allowed pair at any width', async () => {
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'getCollectionById').mockRejectedValue(new NotFoundError());

            renderWithSnackbar(<CollectionDetailContainer id="missing" locale="en-US" />, client);
            await screen.findByText(/couldn.t find that collection/i);
            const bar = document.querySelector('[data-condensed]') as HTMLElement;
            const backs = screen.getAllByRole('link', { name: 'Back to Collections', hidden: true });

            expect(document.querySelectorAll('[data-condensed]')).toHaveLength(1);
            // Three in the tree, two visible at any width: the eyebrow is `hidden nav:inline-flex` and the bar is `nav:hidden`.
            expect(backs).toHaveLength(3);
            expect(bar.contains(backs[0] as HTMLElement)).toBe(true);
            expect(bar.contains(backs[2] as HTMLElement)).toBe(false);
            expect(backs[1]?.className).toContain('nav:inline-flex');
            expect(backs[2]?.className).not.toMatch(/(^|\s)(hidden|nav:hidden)(\s|$)/u);
        });
    });

    it('renders a generic error with retry when the load fails', async () => {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        const getCollectionSpy = vi.spyOn(client, 'getCollectionById').mockRejectedValue(new Error('network down'));

        renderWithSnackbar(<CollectionDetailContainer id="col_1" locale="en-US" />, client);

        expect(await screen.findByRole('alert')).toBeInTheDocument();
        expect(screen.getByText(/couldn.t load this collection/i)).toBeInTheDocument();
        expect(getCollectionSpy).toHaveBeenCalledTimes(1);

        await user.click(screen.getByRole('button', { name: 'Try again' }));

        await vi.waitFor(() => expect(getCollectionSpy).toHaveBeenCalledTimes(2));
    });

    it('renders a distinct not-found with no retry for a 404, and a way back to Collections', async () => {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'getCollectionById').mockRejectedValue(new NotFoundError());

        renderWithSnackbar(<CollectionDetailContainer id="missing" locale="en-US" />, client);

        expect(await screen.findByText(/couldn.t find that collection/i)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();

        // The bar's Back comes first, in the frame; the notice's own action is the last of the two.
        await user.click(screen.getAllByRole('link', { name: 'Back to Collections' }).at(-1) as HTMLElement);

        expect(pushMock).toHaveBeenCalledWith('/en-US/collections');
    });

    it('reports a failure instead of spinning forever for an id that cannot be read (B21)', () => {
        const client = createFakeRecipeServiceClient();
        const getCollectionSpy = vi.spyOn(client, 'getCollectionById');
        const unreadableId = '';

        renderWithSnackbar(<CollectionDetailContainer id={unreadableId} locale="en-US" />, client);

        expect(getCollectionSpy).not.toHaveBeenCalled();
        expect(screen.getByRole('alert')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
        expect(screen.queryByText(/couldn.t find that collection/i)).not.toBeInTheDocument();
    });

    it('⛔ issues NO request during the server render', () => {
        const client = clientSeededWith(makeCollectionWithRecipes());

        const html = renderToString(
            <LocaleProvider locale="en-US">
                <QueryClientProvider client={new QueryClient()}>
                    <RecipeServiceProvider client={client}>
                        <SnackbarHost>
                            <CollectionDetailContainer id="col_1" locale="en-US" />
                        </SnackbarHost>
                    </RecipeServiceProvider>
                </QueryClientProvider>
            </LocaleProvider>,
        );

        expect(html).toContain('Loading collection…');
        expect(client.getCollectionById).not.toHaveBeenCalled();
    });

    it('⛔ keeps a loaded collection when a background refetch fails, says so, and a Try again that works clears it', async () => {
        const user = userEvent.setup();
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const client = clientSeededWith(makeCollectionWithRecipes({ id: 'col_1', name: 'Weeknight dinners' }));

        renderWithSnackbar(<CollectionDetailContainer id="col_1" locale="en-US" />, client, { queryClient });
        await screen.findByRole('heading', { level: 1, name: 'Weeknight dinners' });

        vi.mocked(client.getCollectionById).mockRejectedValueOnce(new Error('network down'));
        await act(async () => {
            await queryClient.refetchQueries({ queryKey: recipeServiceKeys.collection('col_1') });
        });
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 20));
        });

        expect(screen.getByRole('heading', { level: 1, name: 'Weeknight dinners' })).toBeInTheDocument();
        expect(screen.queryByRole('alert', { name: /load/i })).not.toBeInTheDocument();
        expect(screen.getAllByText('We couldn’t refresh this collection.')).not.toHaveLength(0);

        await user.click(screen.getByRole('button', { name: 'Try again' }));

        await waitFor(() => expect(screen.queryAllByText('We couldn’t refresh this collection.')).toHaveLength(0));
    });

    it('scrubs the previous collection’s sheets when the route moves to another collection', async () => {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'getCollectionById').mockImplementation(async (collectionId) =>
            makeCollectionWithRecipes({
                id: collectionId,
                name: collectionId === 'col_a' ? 'Collection A' : 'Collection B',
            }),
        );

        const { rerender } = renderWithSnackbar(<CollectionDetailContainer id="col_a" locale="en-US" />, client);
        const menu = await openMenu(user, 'Collection A');
        await user.click(menu.getByRole('menuitem', { name: 'Delete collection' }));
        expect(await screen.findByRole('alertdialog', { name: 'Delete Collection A?' })).toBeInTheDocument();

        rerender(
            <SnackbarHost>
                <CollectionDetailContainer id="col_b" locale="en-US" />
            </SnackbarHost>,
        );

        expect(await screen.findByRole('heading', { level: 1, name: 'Collection B' })).toBeInTheDocument();
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
});

describe('CollectionDetailContainer — removing a member, with Undo', () => {
    async function removePasta(user: ReturnType<typeof userEvent.setup>) {
        await user.click(await screen.findByRole('button', { name: 'More actions for Weeknight Pasta' }));
        await user.click(
            within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Remove from collection' }),
        );
    }

    it('hides the row at once and says so, sending nothing yet', async () => {
        const user = userEvent.setup();
        const client = clientSeededWith(makeCollectionWithRecipes({ id: 'col_9', name: 'Dinners' }));
        const removeSpy = vi.spyOn(client, 'removeRecipeFromCollection').mockResolvedValue(undefined);

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        await removePasta(user);

        await waitFor(() => expect(screen.queryByRole('link', { name: 'Weeknight Pasta' })).not.toBeInTheDocument());
        expect(screen.getByText('Removed Weeknight Pasta from Dinners.')).toBeInTheDocument();
        expect(screen.getAllByText('1 recipe')).toHaveLength(2);
        expect(removeSpy).not.toHaveBeenCalled();
    });

    it('brings the row back on Undo, and never sends the removal', async () => {
        const user = userEvent.setup();
        const client = clientSeededWith(makeCollectionWithRecipes({ id: 'col_9' }));
        const removeSpy = vi.spyOn(client, 'removeRecipeFromCollection').mockResolvedValue(undefined);

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        await removePasta(user);
        await user.click(await screen.findByRole('button', { name: 'Undo' }));

        expect(await screen.findByRole('link', { name: 'Weeknight Pasta' })).toBeInTheDocument();
        expect(removeSpy).not.toHaveBeenCalled();
    });

    it('sends the removal when the snackbar times out', async () => {
        const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const client = clientSeededWith(makeCollectionWithRecipes({ id: 'col_9' }));
        const removeSpy = vi.spyOn(client, 'removeRecipeFromCollection').mockResolvedValue(undefined);

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        await removePasta(user);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(6000);
        });

        expect(removeSpy).toHaveBeenCalledExactlyOnceWith('col_9', 'rec_1');
    });
});

/**
 * The collection's OWN visibility, in its header's meta line ("🔒 Private · 6 recipes"). A private member recipe now draws a
 * "Private" status pill of its own on its tile (UI Designer ruling, 2026-11-03: Draft and Private are pills with words), so the
 * bare word is on the page twice; the header's is the one with a separator (`data-sep`), and the one these tests are about.
 */
function headerVisibility(word: 'Private' | 'Public'): HTMLElement {
    const own = screen.getAllByText(word).filter((node) => node.hasAttribute('data-sep'));

    if (own.length !== 1) {
        throw new Error(`expected the header's one "${word}", found ${String(own.length)}`);
    }

    return own[0] as HTMLElement;
}

/**
 * A collection with one PRIVATE member beside the public ones, so the word "Private" is on the page twice again (the
 * header's and the member tile's pill) and `headerVisibility` has to tell them apart.
 */
function makeCollectionWithPrivateMember(overrides: Parameters<typeof makeCollectionWithRecipes>[0] = {}) {
    const base = makeCollectionWithRecipes(overrides);

    return {
        ...base,
        recipes: [
            ...base.recipes,
            {
                // Published but private: a private member is what the visibility rule filters, whatever its status.
                ...makePublicRecipe({ id: 'rec_3', title: 'Secret Stew', visibility: 'private' }),
                addedVia: 'manual' as const,
            },
        ],
    };
}

describe('CollectionDetailContainer — visibility, with Undo and the Pro sheet', () => {
    it('makes a public collection private at once, says so, and Undo changes it back', async () => {
        const user = userEvent.setup();
        let server = 'public';
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'getCollectionById').mockImplementation(async () =>
            makeCollectionWithPrivateMember({
                id: 'col_9',
                name: 'Dinners',
                visibility: server as 'public' | 'private',
            }),
        );
        const update = vi.spyOn(client, 'updateCollection').mockImplementation(async (_id, request) => {
            server = request.visibility ?? server;

            return makeCollectionWithRecipes();
        });

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        await user.click((await openMenu(user, 'Dinners')).getByRole('menuitem', { name: 'Make private' }));

        expect(await screen.findByText('Collection is now private.')).toBeInTheDocument();
        await waitFor(() => expect(update).toHaveBeenCalledWith('col_9', { visibility: 'private' }));
        expect(headerVisibility('Private')).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Undo' }));

        await waitFor(() => expect(update).toHaveBeenLastCalledWith('col_9', { visibility: 'public' }));
        expect(await screen.findByText('Public')).toBeInTheDocument();
    });

    it('under upsell, opens the Pro sheet for making a collection private, and sends nothing', async () => {
        const user = userEvent.setup();
        useUserProfileMock.mockReturnValue(profileWith('upsell'));
        const client = clientSeededWith(
            makeCollectionWithPrivateMember({ id: 'col_9', name: 'Dinners', visibility: 'public' }),
        );
        const update = vi.spyOn(client, 'updateCollection');

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        await user.click((await openMenu(user, 'Dinners')).getByRole('menuitem', { name: 'Make private' }));

        const sheet = await screen.findByRole('dialog', { name: 'Private collections are part of Pro.' });
        // The subscription entry points ship off (spec 010 T-035): the sheet states the fact and offers only a close control.
        expect(within(sheet).queryByRole('button', { name: 'See Pro' })).not.toBeInTheDocument();
        expect(update).not.toHaveBeenCalled();

        await user.click(within(sheet).getByRole('button', { name: 'Not now' }));

        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    // Plan 2026-10-14-009 D14 (owner ruling 2026-10-13): no paid feature and no upsell under hidden, a failed read, or
    // while the profile loads — the ⋯ menu has no visibility item for a public collection.
    it.each([
        ['hidden', profileWith('hidden')],
        ['a failed profile read', { status: 'error', data: undefined }],
        ['a profile still loading', { status: 'pending', data: undefined }],
    ] as const)('⛔ under %s, a public collection’s menu offers no Make private', async (_label, stub) => {
        const user = userEvent.setup();
        useUserProfileMock.mockReturnValue(stub);
        const client = clientSeededWith(
            makeCollectionWithPrivateMember({ id: 'col_9', name: 'Dinners', visibility: 'public' }),
        );

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        const menu = await openMenu(user, 'Dinners');

        expect(menu.queryByRole('menuitem', { name: 'Make private' })).toBeNull();
        expect(menu.getByRole('menuitem', { name: 'Rename' })).toBeInTheDocument();
    });

    // Plan 2026-10-14-009 T1: a downgraded owner cannot take Public back, so Make public asks first.
    it.each([
        ['hidden', profileWith('hidden'), "You won't be able to make this one private again."],
        ['upsell', profileWith('upsell'), "To make this one private again, you'll need Pro."],
        [
            'a profile still loading',
            { status: 'pending', data: undefined },
            'You may not be able to make this one private again.',
        ],
    ] as const)(
        'under %s, Make public on a private collection asks first, and Keep private sends nothing',
        async (_label, stub, cost) => {
            const user = userEvent.setup();
            useUserProfileMock.mockReturnValue(stub);
            const client = clientSeededWith(
                makeCollectionWithPrivateMember({ id: 'col_9', name: 'Dinners', visibility: 'private' }),
            );
            const update = vi.spyOn(client, 'updateCollection');

            renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
            await user.click((await openMenu(user, 'Dinners')).getByRole('menuitem', { name: 'Make public' }));

            const dialog = await screen.findByRole('alertdialog', { name: 'Make this collection public?' });
            expect(
                within(dialog).getByText(`Anyone can see a public collection and save a copy. ${cost}`),
            ).toBeInTheDocument();
            expect(update).not.toHaveBeenCalled();

            await user.click(within(dialog).getByRole('button', { name: 'Keep private' }));

            await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
            expect(update).not.toHaveBeenCalled();
            expect(headerVisibility('Private')).toBeInTheDocument();
        },
    );

    it('under hidden, confirming Make public sends the change, with no Undo back to private', async () => {
        const user = userEvent.setup();
        useUserProfileMock.mockReturnValue(profileWith('hidden'));
        const client = clientSeededWith(
            makeCollectionWithPrivateMember({ id: 'col_9', name: 'Dinners', visibility: 'private' }),
        );
        const update = vi.spyOn(client, 'updateCollection').mockResolvedValue(makeCollectionWithRecipes());

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        await user.click((await openMenu(user, 'Dinners')).getByRole('menuitem', { name: 'Make public' }));
        await user.click(
            within(await screen.findByRole('alertdialog', { name: 'Make this collection public?' })).getByRole(
                'button',
                { name: 'Make public' },
            ),
        );

        await waitFor(() => expect(update).toHaveBeenCalledWith('col_9', { visibility: 'public' }));
        expect(await screen.findByText('Collection is now public.')).toBeInTheDocument();
        expect(screen.queryByRole('alertdialog')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    });

    it('under granted, Make public on a private collection is one tap, with no confirm', async () => {
        const user = userEvent.setup();
        const client = clientSeededWith(
            makeCollectionWithPrivateMember({ id: 'col_9', name: 'Dinners', visibility: 'private' }),
        );
        const update = vi.spyOn(client, 'updateCollection').mockResolvedValue(makeCollectionWithRecipes());

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        await user.click((await openMenu(user, 'Dinners')).getByRole('menuitem', { name: 'Make public' }));

        await waitFor(() => expect(update).toHaveBeenCalledWith('col_9', { visibility: 'public' }));
        expect(screen.queryByRole('alertdialog')).toBeNull();
    });
});

describe('CollectionDetailContainer — rename, delete and Save a copy', () => {
    it('renames in the sheet, which opens filled in, and closes when it is saved', async () => {
        const user = userEvent.setup();
        const client = clientSeededWith(
            makeCollectionWithRecipes({ id: 'col_9', name: 'Dinners', description: 'Quick' }),
        );
        const update = vi.spyOn(client, 'updateCollection').mockResolvedValue(makeCollectionWithRecipes());

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        await user.click((await openMenu(user, 'Dinners')).getByRole('menuitem', { name: 'Rename' }));
        const sheet = await screen.findByRole('dialog', { name: 'Rename collection' });
        const name = within(sheet).getByRole<HTMLInputElement>('textbox', { name: 'Name' });

        expect(name.value).toBe('Dinners');

        await user.clear(name);
        await user.type(name, 'Weeknights');
        await user.click(within(sheet).getByRole('button', { name: 'Save name' }));

        await waitFor(() => expect(update).toHaveBeenCalledWith('col_9', { name: 'Weeknights', description: 'Quick' }));
        await waitFor(() =>
            expect(screen.queryByRole('dialog', { name: 'Rename collection' })).not.toBeInTheDocument(),
        );
    });

    it('says a failed rename and keeps the sheet open', async () => {
        const user = userEvent.setup();
        const client = clientSeededWith(makeCollectionWithRecipes({ id: 'col_9', name: 'Dinners' }));
        vi.spyOn(client, 'updateCollection').mockRejectedValue(new Error('nope'));

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        await user.click((await openMenu(user, 'Dinners')).getByRole('menuitem', { name: 'Rename' }));
        await user.click(await screen.findByRole('button', { name: 'Save name' }));

        expect(await screen.findByText('We couldn’t rename the collection. Try again.')).toBeInTheDocument();
        expect(screen.getByRole('dialog', { name: 'Rename collection' })).toBeInTheDocument();
    });

    it('deletes after confirmation and navigates back to the list; Keep collection leaves it alone', async () => {
        const user = userEvent.setup();
        const client = clientSeededWith(makeCollectionWithRecipes({ id: 'col_9', name: 'Dinners' }));
        const deleteSpy = vi.spyOn(client, 'deleteCollection').mockResolvedValue(undefined);

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        await user.click((await openMenu(user, 'Dinners')).getByRole('menuitem', { name: 'Delete collection' }));
        await user.click(await screen.findByRole('button', { name: 'Keep collection' }));

        expect(deleteSpy).not.toHaveBeenCalled();

        await user.click((await openMenu(user, 'Dinners')).getByRole('menuitem', { name: 'Delete collection' }));
        expect(await screen.findByText('The 2 recipes stay in your library.')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Delete collection' }));

        await vi.waitFor(() => {
            expect(pushMock).toHaveBeenCalledWith('/en-US/collections');
        });
        expect(deleteSpy).toHaveBeenCalledWith('col_9');
    });

    // Drift settled with mobile (its Android crash fix): the confirm dialog closes BEFORE the route changes, in one
    // shared flow. On web the push used to fire from the mutation's own onSuccess with the dialog still mounted.
    it('closes the confirm dialog before it leaves, and leaves exactly once', async () => {
        const user = userEvent.setup();
        const client = clientSeededWith(makeCollectionWithRecipes({ id: 'col_9', name: 'Dinners' }));
        vi.spyOn(client, 'deleteCollection').mockResolvedValue(undefined);
        const dialogOpenWhenLeaving: boolean[] = [];
        pushMock.mockImplementation(() => {
            dialogOpenWhenLeaving.push(isOpen(screen.queryByRole('alertdialog')));
        });

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        await user.click((await openMenu(user, 'Dinners')).getByRole('menuitem', { name: 'Delete collection' }));
        await user.click(await screen.findByRole('button', { name: 'Delete collection' }));

        await vi.waitFor(() => {
            expect(pushMock).toHaveBeenCalledWith('/en-US/collections');
        });
        expect(dialogOpenWhenLeaving).toEqual([false]);
    });

    it('says a failed delete in the dialog, which stays open', async () => {
        const user = userEvent.setup();
        const client = clientSeededWith(makeCollectionWithRecipes({ id: 'col_9', name: 'Dinners' }));
        vi.spyOn(client, 'deleteCollection').mockRejectedValue(new Error('nope'));

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        await user.click((await openMenu(user, 'Dinners')).getByRole('menuitem', { name: 'Delete collection' }));
        await user.click(await screen.findByRole('button', { name: 'Delete collection' }));

        expect(await screen.findByText('We couldn’t delete this collection. Try again.')).toBeInTheDocument();
        expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    });

    it('saves a copy of the collection and opens the copy', async () => {
        const user = userEvent.setup();
        const client = clientSeededWith(makeCollectionWithRecipes({ id: 'col_9', name: 'Dinners' }));
        const cloneSpy = vi
            .spyOn(client, 'cloneCollection')
            .mockResolvedValue(makeCollectionWithRecipes({ id: 'col_copy' }));

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        await user.click((await openMenu(user, 'Dinners')).getByRole('menuitem', { name: 'Save a copy' }));

        await vi.waitFor(() => {
            expect(pushMock).toHaveBeenCalledWith('/en-US/collections/col_copy');
        });
        expect(cloneSpy).toHaveBeenCalledWith('col_9', undefined);
    });

    it('says a failed copy', async () => {
        const user = userEvent.setup();
        const client = clientSeededWith(makeCollectionWithRecipes({ id: 'col_9', name: 'Dinners' }));
        vi.spyOn(client, 'cloneCollection').mockRejectedValue(new Error('nope'));

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        await user.click((await openMenu(user, 'Dinners')).getByRole('menuitem', { name: 'Save a copy' }));

        expect(await screen.findByText('We couldn’t save a copy of this collection. Try again.')).toBeInTheDocument();
    });

    it('offers Pull updates for a copy only, and opens the preview', async () => {
        const user = userEvent.setup();
        const client = clientSeededWith(makeClonedCollection({ name: 'Dinners' }));
        const preview = vi
            .spyOn(client, 'previewPullFromSource')
            .mockResolvedValue({ added: ['rec_new'], removed: [], unchanged: ['rec_1'] });

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        await user.click((await openMenu(user, 'Dinners')).getByRole('menuitem', { name: 'Pull updates' }));

        expect(await screen.findByRole('heading', { name: 'Pull Updates from Source Collection' })).toBeInTheDocument();
        expect(preview).toHaveBeenCalledWith('col_9');
        expect(screen.getByText('Copied from \u2068@sourcechef\u2069 (\u2068Source Chef\u2069)')).toBeInTheDocument();
    });

    it('draws no Pull updates for an original collection', async () => {
        const user = userEvent.setup();
        const client = clientSeededWith(makeCollectionWithRecipes({ id: 'col_9', name: 'Dinners' }));

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);

        expect((await openMenu(user, 'Dinners')).queryByRole('menuitem', { name: 'Pull updates' })).toBeNull();
    });

    it('opens the original from “Copied from …”', async () => {
        const user = userEvent.setup();
        const client = clientSeededWith(makeClonedCollection());

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        await user.click(
            await screen.findByRole('button', {
                name: 'Copied from \u2068@sourcechef\u2069 (\u2068Source Chef\u2069)',
            }),
        );

        expect(pushMock).toHaveBeenCalledWith('/en-US/collections/col_src');
    });
});

describe('CollectionDetailContainer — the add-recipes picker', () => {
    const library = [
        makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' }),
        makePublicRecipe({ id: 'rec_3', title: 'Tomato Soup' }),
    ];

    function pickerClient() {
        // A server that remembers who is in the collection, so the refetch after the last toggle agrees with the cache.
        const members = [
            { ...makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' }), addedVia: 'manual' as const },
            { ...makePublicRecipe({ id: 'rec_2', title: 'Sunday Roast' }), addedVia: 'manual' as const },
        ];
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'getCollectionById').mockImplementation(async () =>
            makeCollectionWithRecipes({ id: 'col_9', name: 'Dinners', recipes: [...members] }),
        );
        vi.spyOn(client, 'addRecipeToCollection').mockImplementation(async (_id, recipeId) => {
            const added = library.find((recipe) => recipe.id === recipeId);

            if (added !== undefined) {
                members.push({ ...added, addedVia: 'manual' });
            }

            return { collectionId: 'col_9', recipeId, addedVia: 'manual', createdAt: 'x' };
        });
        vi.spyOn(client, 'removeRecipeFromCollection').mockImplementation(async (_id, recipeId) => {
            members.splice(
                members.findIndex((member) => member.id === recipeId),
                1,
            );
        });
        vi.spyOn(client, 'listRecipes').mockResolvedValue({
            data: library,
            total: library.length,
            page: 1,
            pageSize: 100,
            hasMore: false,
        });

        return client;
    }

    it('opens a sheet "Add to Dinners" with the cook’s recipes, the members already checked', async () => {
        const user = userEvent.setup();
        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, pickerClient());

        await user.click(await screen.findByRole('button', { name: 'Add recipes' }));
        const sheet = await screen.findByRole('dialog', { name: 'Add to Dinners' });

        expect(await within(sheet).findByRole('checkbox', { name: 'Weeknight Pasta' })).toHaveAttribute(
            'aria-checked',
            'true',
        );
        expect(within(sheet).getByRole('checkbox', { name: 'Tomato Soup' })).toHaveAttribute('aria-checked', 'false');
    });

    it('saves a toggle at once, announces it, and Done says what changed', async () => {
        const user = userEvent.setup();
        const client = pickerClient();
        const add = vi.mocked(client.addRecipeToCollection);

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        await user.click(await screen.findByRole('button', { name: 'Add recipes' }));
        const sheet = await screen.findByRole('dialog', { name: 'Add to Dinners' });

        await user.click(await within(sheet).findByRole('checkbox', { name: 'Tomato Soup' }));

        await waitFor(() => expect(add).toHaveBeenCalledWith('col_9', 'rec_3'));
        expect(within(sheet).getByRole('checkbox', { name: 'Tomato Soup' })).toHaveAttribute('aria-checked', 'true');
        expect(within(sheet).getByRole('button', { name: 'Done · 1 added' })).toBeInTheDocument();
        expect(
            within(sheet)
                .getAllByRole('status')
                .some((node) => node.textContent === 'Added Tomato Soup'),
        ).toBe(true);
    });

    it('flips a refused toggle back and says so', async () => {
        const user = userEvent.setup();
        const client = pickerClient();
        vi.mocked(client.addRecipeToCollection).mockRejectedValue(new Error('nope'));

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        await user.click(await screen.findByRole('button', { name: 'Add recipes' }));
        const sheet = await screen.findByRole('dialog', { name: 'Add to Dinners' });
        await user.click(await within(sheet).findByRole('checkbox', { name: 'Tomato Soup' }));

        expect(await within(sheet).findByText('Couldn’t add Tomato Soup. Try again.')).toBeInTheDocument();
        expect(within(sheet).getByRole('checkbox', { name: 'Tomato Soup' })).toHaveAttribute('aria-checked', 'false');
        expect(within(sheet).getByRole('button', { name: 'Done' })).toBeInTheDocument();
    });

    it('reads add → remove as no change on Done', async () => {
        const user = userEvent.setup();
        const client = pickerClient();

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        await user.click(await screen.findByRole('button', { name: 'Add recipes' }));
        const sheet = await screen.findByRole('dialog', { name: 'Add to Dinners' });
        const soup = await within(sheet).findByRole('checkbox', { name: 'Tomato Soup' });

        await user.click(soup);
        await user.click(soup);

        await waitFor(() => expect(within(sheet).getByRole('button', { name: 'Done' })).toBeInTheDocument());
    });

    it('narrows the rows by the search, and Done closes the sheet', async () => {
        const user = userEvent.setup();
        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, pickerClient());

        await user.click(await screen.findByRole('button', { name: 'Add recipes' }));
        const sheet = await screen.findByRole('dialog', { name: 'Add to Dinners' });
        await within(sheet).findByRole('checkbox', { name: 'Tomato Soup' });
        await user.type(within(sheet).getByRole('searchbox', { name: 'Search your recipes' }), 'soup');

        expect(within(sheet).queryByRole('checkbox', { name: 'Weeknight Pasta' })).toBeNull();

        await user.click(within(sheet).getByRole('button', { name: 'Done' }));

        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add to Dinners' })).not.toBeInTheDocument());
    });
});

describe('CollectionDetailContainer — creating a recipe from the empty picker', () => {
    // Drift settled with mobile: the picker closes BEFORE the route changes (a native Modal left open is re-parented by
    // the pop); web used to navigate with the picker still open.
    it('closes the picker before it opens the editor', async () => {
        const user = userEvent.setup();
        const client = clientSeededWith(makeCollectionWithRecipes({ id: 'col_9', name: 'Dinners', recipes: [] }));
        vi.spyOn(client, 'listRecipes').mockResolvedValue({
            data: [],
            total: 0,
            page: 1,
            pageSize: 100,
            hasMore: false,
        });
        const pickerOpenWhenLeaving: boolean[] = [];
        pushMock.mockImplementation(() => {
            pickerOpenWhenLeaving.push(isOpen(screen.queryByRole('dialog', { name: 'Add to Dinners' })));
        });

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);
        await user.click((await screen.findAllByRole('button', { name: 'Add recipes' }))[1] as HTMLElement);
        await user.click(await screen.findByRole('button', { name: 'Add a recipe' }));

        expect(pushMock).toHaveBeenCalledWith('/en-US/recipes/new');
        expect(pickerOpenWhenLeaving).toEqual([false]);
    });
});

describe('CollectionDetailContainer — an empty collection', () => {
    it('says so, and Add recipes opens the picker', async () => {
        const user = userEvent.setup();
        const client = clientSeededWith(makeCollectionWithRecipes({ id: 'col_9', name: 'Dinners', recipes: [] }));
        vi.spyOn(client, 'listRecipes').mockResolvedValue({
            data: [],
            total: 0,
            page: 1,
            pageSize: 100,
            hasMore: false,
        });

        renderWithSnackbar(<CollectionDetailContainer id="col_9" locale="en-US" />, client);

        expect(await screen.findByRole('heading', { level: 2, name: 'No recipes here yet' })).toBeInTheDocument();

        await user.click(screen.getAllByRole('button', { name: 'Add recipes' })[1] as HTMLElement);

        expect(await screen.findByRole('dialog', { name: 'Add to Dinners' })).toBeInTheDocument();
        expect(await screen.findByText('You have no recipes yet.')).toBeInTheDocument();
    });
});
