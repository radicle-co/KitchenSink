/**
 * Component tests for RecipeVersionsContainer (T069 web version-history wiring; W6 Task 5 preview/compare
 * wiring). Covers every state the container renders — loading (either the versions or the recipe query
 * pending), error (with retry that refetches both), and ready (delegates to the shared RecipeVersionList
 * with the current version marked) — plus the restore flow: the mutation is wired with the correct version
 * number and the restoring row shows a busy status with all restore actions disabled. W6 Task 5 adds: the
 * Preview modal (opened from a row, reading the target's snapshot straight off the already-loaded versions
 * list — no extra fetch — with a "changed from current" line and a busy Restore-from-preview action), the
 * two-version Compare view (a checkbox-per-row selection capped at two, diffed via `diffSnapshots`), and a
 * "Back to recipe" control present in every state (loading/error/populated), not just populated.
 *
 * Pinned back bar (`docs/design/uiRefreshWorkshop5/pinnedBackBar.md` §6): each state sits in the `PushedPageFrame`, so below
 * 840 Back is in the bar and from 840 it is the header's eyebrow. jsdom applies no stylesheet, so both are in its tree and
 * the breakpoint is asserted through the classes that carry it; and the loading state is drawn by `RecipeVersionsRouteLoading`,
 * which `loading.tsx` also renders, so a frame in both places would draw TWO bars: every state is asserted to have one.
 * A browser shows exactly one Back at each width (`tests/e2e/versions.spec.ts`).
 *
 * Migrated (CP-6 T3) off `vi.mock('@kitchensink/recipe-service-client/hooks', ...)` onto the type-checked
 * fake-client seam: `renderWithRecipeClient` mounts the container through the REAL query/mutation hooks over
 * a real, network-guarded `RecipeServiceClient` (`createFakeRecipeServiceClient`), stubbed per test with
 * type-checked `vi.spyOn(client, '<method>')`. The B17 conflict-refetch tests now drive the container's OWN
 * `onError` callback by rejecting `restoreRecipeVersion` for real, instead of grabbing the mutate call's
 * options object and invoking `onError` by hand — a more faithful reproduction, not a loosened one.
 *
 * `next/navigation` is mocked (mirroring `RecipeDetailContainer.test.tsx`/`RecipeListContainer.test.tsx`) —
 * the container reads `locale` off `useParams` and navigates "Back to recipe" via `useRouter`, both of which
 * throw/return `null` outside an actual Next app-router tree.
 */
import { LocaleProvider } from '@commise/i18n/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { commonMessages } from '@commise/features-core/common';
import { NotFoundError, VersionConflictError, VersionLineUnrestorableError } from '@kitchensink/recipe-service-client';
import { RecipeServiceProvider } from '@kitchensink/recipe-service-client/hooks';
import { createFakeRecipeServiceClient } from '@kitchensink/recipe-service-client/testing';
import type { RecipeServiceClient } from '@kitchensink/recipe-service-client';
import type { RecipeSnapshot } from '@kitchensink/recipe-core';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { expectOneBackInBarAndOneInHeader, renderWithRecipeClient } from '@commise/test-utils';
import { buttonSurfaceClass } from '@commise/ui/button';
import { SnackbarHost } from '@commise/ui/snackbar';
import type { ReactElement } from 'react';

import { RecipeVersionsContainer } from '@/components/recipes/RecipeVersionsContainer';

import { makeRecipeDetail } from './__fixtures__/recipeFixtures';
import { makeRecipeVersion } from './__fixtures__/versionFixtures';

/** Choose an entry from a version row's ⋯ menu. */
async function chooseRowAction(
    user: ReturnType<typeof userEvent.setup>,
    version: number,
    label: string,
): Promise<void> {
    await user.click(await screen.findByRole('button', { name: `More actions for version ${version}` }));
    await user.click(screen.getByRole('menuitem', { name: label }));
}

/** The container under the snackbar host the app shell mounts (a restore says so, with Undo). */
const renderVersions = (ui: ReactElement, client: RecipeServiceClient): ReturnType<typeof renderWithRecipeClient> =>
    renderWithRecipeClient(<SnackbarHost>{ui}</SnackbarHost>, client);

const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }));

vi.mock('next/navigation', () => ({
    useParams: () => ({ locale: 'en-US', id: 'rec_1' }),
    useRouter: () => ({ push: pushMock }),
}));

afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
});

/** Two hand-authored snapshots (mirroring the shared "changed-fields" fixture pattern used by
 *  `RecipeVersionList.test.tsx`) whose title AND step content differ — so Preview/Compare's diff output is
 *  meaningful rather than the all-zero tally the default `makeRecipeVersion` fixture would produce (its
 *  successive versions differ only in `snapshot.version`, a field `diffSnapshots` deliberately excludes). */
const priorSnapshot: RecipeSnapshot = {
    version: 1,
    title: 'Weeknight Pasta',
    description: 'A fast, comforting weeknight dinner.',
    steps: [{ id: 'step_1', recipeId: 'rec_1', stepNumber: 1, instruction: 'Boil water.' }],
    ingredients: [],
    servings: 4,
    prepTimeMinutes: 10,
    cookTimeMinutes: 20,
};
const revisedSnapshot: RecipeSnapshot = {
    ...priorSnapshot,
    version: 2,
    title: 'Weeknight Pasta, Revised',
    steps: [{ id: 'step_1', recipeId: 'rec_1', stepNumber: 1, instruction: 'Boil salted water.' }],
};

/** A client whose `listRecipeVersions`/`getRecipeById` resolve to a ready two-version state (v1, v2 current). */
function readyTwoVersionsClient(): RecipeServiceClient {
    const client = createFakeRecipeServiceClient();
    vi.spyOn(client, 'listRecipeVersions').mockResolvedValue([
        makeRecipeVersion({ versionNumber: 1 }),
        makeRecipeVersion({ versionNumber: 2 }),
    ]);
    vi.spyOn(client, 'getRecipeById').mockResolvedValue(makeRecipeDetail({ currentVersion: 2 }));

    return client;
}

describe('RecipeVersionsContainer', () => {
    it('renders the loading state while either query is pending', () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipeVersions').mockReturnValue(new Promise(() => {}));
        vi.spyOn(client, 'getRecipeById').mockReturnValue(new Promise(() => {}));

        renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);

        expect(screen.getByRole('status', { name: 'Loading version history…' })).toBeInTheDocument();
    });

    // D3: the pending state is the history's shape — the header the settled list draws, and three placeholder rows — not a
    // line of text under a floating link.
    it('draws the loading state as the settled list’s header over three placeholder rows (D3)', () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipeVersions').mockReturnValue(new Promise(() => {}));
        vi.spyOn(client, 'getRecipeById').mockReturnValue(new Promise(() => {}));

        const { container } = renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);

        expect(screen.getByRole('heading', { level: 1, name: 'Version history' })).toBeInTheDocument();
        expect(container.querySelectorAll('[data-skeleton-row]')).toHaveLength(3);
    });

    it('announces the loading label as the live region CONTENT, not only its aria-label', () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipeVersions').mockReturnValue(new Promise(() => {}));
        vi.spyOn(client, 'getRecipeById').mockReturnValue(new Promise(() => {}));

        renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);

        // A `role="status"` node rendered EMPTY is doubly broken: zero-height (nothing for a sighted viewer,
        // and Playwright resolves it as `hidden`) AND silent, because a live region announces its CONTENT, not
        // its label. The localized label must be the visible caption.
        expect(screen.getByRole('status', { name: 'Loading version history…' })).toHaveTextContent(
            'Loading version history…',
        );
    });

    it('renders a generic error whose retry refetches the failed read and recovers', async () => {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        const versionsSpy = vi
            .spyOn(client, 'listRecipeVersions')
            .mockRejectedValueOnce(new Error('boom'))
            .mockResolvedValueOnce([makeRecipeVersion({ versionNumber: 1 }), makeRecipeVersion({ versionNumber: 2 })]);
        vi.spyOn(client, 'getRecipeById').mockResolvedValue(makeRecipeDetail({ currentVersion: 2 }));
        vi.spyOn(console, 'error').mockImplementation(() => undefined);

        renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);

        expect(await screen.findByRole('alert')).toHaveTextContent(/couldn.t load the version history/i);
        expect(versionsSpy).toHaveBeenCalledTimes(1);
        // D13: the failed state keeps the history's header and wears the design-system button, not a raw one. (Try again is the quiet tier since componentFixes.md §1)
        expect(screen.getByRole('heading', { level: 1, name: 'Version history' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Try again' }).className.split(/\s+/u)).toEqual(
            expect.arrayContaining(buttonSurfaceClass('quiet').split(/\s+/u)),
        );

        await user.click(screen.getByRole('button', { name: 'Try again' }));

        // A retry that re-rendered the cached failure would leave the alert up with one call; the boundary's query
        // reset makes it a real second request, and the history renders.
        expect(await screen.findByText('Current version')).toBeInTheDocument();
        expect(versionsSpy).toHaveBeenCalledTimes(2);
    });

    // hiddenViews AE8/R10: a 404 says the shared reader sentence and offers NO retry (a retry cannot make a deleted, private or
    // hidden recipe appear); the header's Back stays. Either read can be the one that 404s.
    it.each([
        ['the versions read', 'listRecipeVersions'],
        ['the recipe read', 'getRecipeById'],
    ] as const)('says the shared sentence with no retry when %s is a 404, and keeps Back', async (_name, failing) => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipeVersions').mockResolvedValue([makeRecipeVersion({ versionNumber: 1 })]);
        vi.spyOn(client, 'getRecipeById').mockResolvedValue(makeRecipeDetail({ currentVersion: 1 }));
        vi.spyOn(client, failing).mockRejectedValue(new NotFoundError('Recipe not found'));
        vi.spyOn(console, 'error').mockImplementation(() => undefined);

        renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);

        expect(await screen.findByRole('alert')).toHaveTextContent(commonMessages.en.recipeUnavailable);
        expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
        expectOneBackInBarAndOneInHeader('Back to recipe');
    });

    it('⛔ issues NO request during the server render, which is the loading state with its way back', () => {
        const client = createFakeRecipeServiceClient();
        const versionsSpy = vi.spyOn(client, 'listRecipeVersions');
        const recipeSpy = vi.spyOn(client, 'getRecipeById');

        // The route's client component still renders on the Next server, where a suspense read would fetch and
        // the browser client's retry policy would stall the response on the server's auth-not-ready error.
        const html = renderToString(
            <LocaleProvider locale="en-US">
                <QueryClientProvider client={new QueryClient()}>
                    <RecipeServiceProvider client={client}>
                        <RecipeVersionsContainer recipeId="rec_1" />
                    </RecipeServiceProvider>
                </QueryClientProvider>
            </LocaleProvider>,
        );

        expect(html).toContain('Loading version history…');
        expect(html).toContain('Back to recipe');
        expect(versionsSpy).not.toHaveBeenCalled();
        expect(recipeSpy).not.toHaveBeenCalled();
    });

    describe('settled but absent (B21 — the state you cannot get out of)', () => {
        // Both `useRecipeVersions` and `useRecipe` disable themselves for an empty id, which is exactly the
        // settled-with-nothing shape: `isLoading` false (a disabled query is pending but not FETCHING),
        // `isError` false, `data` undefined. This container used to route that back into its LOADING
        // affordance — a permanent spinner — while the mobile `RecipeVersionsScreen` routed the same shape
        // into ERROR. Web converges on mobile.
        it('reports a failure instead of spinning forever', () => {
            const client = createFakeRecipeServiceClient();
            const versionsSpy = vi.spyOn(client, 'listRecipeVersions');
            const recipeSpy = vi.spyOn(client, 'getRecipeById');

            renderVersions(<RecipeVersionsContainer recipeId="" />, client);

            expect(versionsSpy).not.toHaveBeenCalled();
            expect(recipeSpy).not.toHaveBeenCalled();
            expect(screen.getByRole('alert')).toBeInTheDocument();
            expect(screen.getByText(/couldn.t load the version history/i)).toBeInTheDocument();
            expect(screen.queryByRole('status', { name: 'Loading version history…' })).not.toBeInTheDocument();
        });

        it('offers BOTH ways out — retry and Back to recipe', () => {
            const client = createFakeRecipeServiceClient();

            renderVersions(<RecipeVersionsContainer recipeId="" />, client);

            expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
            expect(screen.getAllByRole('link', { name: 'Back to recipe' }).length).toBeGreaterThan(0);
        });
    });

    it('renders the version list with the current version marked', async () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipeVersions').mockResolvedValue([
            makeRecipeVersion({ versionNumber: 1 }),
            makeRecipeVersion({ versionNumber: 2 }),
            makeRecipeVersion({ versionNumber: 3 }),
        ]);
        vi.spyOn(client, 'getRecipeById').mockResolvedValue(makeRecipeDetail({ currentVersion: 3 }));

        renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);

        // The pending state shows the same title (no layout shift), so the list is what is waited for.
        expect(await screen.findByText('Current version')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'More actions for version 1' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'More actions for version 2' })).toBeInTheDocument();
        // The current version (3) has nothing to restore or compare, so no menu.
        expect(screen.queryByRole('button', { name: 'More actions for version 3' })).not.toBeInTheDocument();
    });

    it('restores the chosen version with the correct version number', async () => {
        const user = userEvent.setup();
        const client = readyTwoVersionsClient();
        const restoreSpy = vi.spyOn(client, 'restoreRecipeVersion').mockReturnValue(new Promise(() => {}));

        renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);

        await chooseRowAction(user, 1, 'Restore this version');

        expect(restoreSpy).toHaveBeenCalledWith('rec_1', 1);
    });

    describe('restore failure (B17: no silent no-op)', () => {
        it('surfaces the conflict banner when the restore 409s (not a silent no-op)', async () => {
            const user = userEvent.setup();
            const client = readyTwoVersionsClient();
            // A restore that fails with a 409 leaves the mutation carrying a VersionConflictError.
            vi.spyOn(client, 'restoreRecipeVersion').mockRejectedValue(new VersionConflictError(3, 1));

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);
            await chooseRowAction(user, 1, 'Restore this version');

            // The failure is a mandated UI state — the conflict copy, not a silent no-op.
            await vi.waitFor(() =>
                expect(screen.getByRole('alert').textContent).toContain(
                    'This recipe changed since you opened its history',
                ),
            );
        });

        it('⛔ surfaces a REFUSED restore — nothing changed, and the preview shows which line (plan 002 R52)', async () => {
            const user = userEvent.setup();
            const client = readyTwoVersionsClient();
            vi.spyOn(client, 'restoreRecipeVersion').mockRejectedValue(new VersionLineUnrestorableError([0]));

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);
            await chooseRowAction(user, 1, 'Restore this version');

            await vi.waitFor(() =>
                expect(screen.getByRole('alert').textContent).toBe(
                    'This version can’t be restored: one of its ingredients no longer exists, and this version didn’t save its name. Nothing was changed. Preview the version to see which one.',
                ),
            );
        });

        it('surfaces the generic banner for a non-conflict restore failure', async () => {
            const user = userEvent.setup();
            const client = readyTwoVersionsClient();
            vi.spyOn(client, 'restoreRecipeVersion').mockRejectedValue(new Error('network down'));

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);
            await chooseRowAction(user, 1, 'Restore this version');

            await vi.waitFor(() =>
                expect(screen.getByRole('alert').textContent).toBe('We couldn’t restore that version. Try again.'),
            );
        });

        it('refetches both queries when the restore fails with a conflict', async () => {
            const user = userEvent.setup();
            const client = readyTwoVersionsClient();
            const versionsSpy = vi.mocked(client.listRecipeVersions);
            const recipeSpy = vi.mocked(client.getRecipeById);
            vi.spyOn(client, 'restoreRecipeVersion').mockRejectedValue(new VersionConflictError(3, 1));

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);
            await chooseRowAction(user, 1, 'Restore this version');

            // Initial mount = 1 call each; a conflict-triggered refetch adds a second.
            await vi.waitFor(() => expect(versionsSpy).toHaveBeenCalledTimes(2));
            expect(recipeSpy).toHaveBeenCalledTimes(2);
        });

        it('does NOT refetch when the restore fails with a non-conflict error', async () => {
            const user = userEvent.setup();
            const client = readyTwoVersionsClient();
            const versionsSpy = vi.mocked(client.listRecipeVersions);
            const recipeSpy = vi.mocked(client.getRecipeById);
            vi.spyOn(client, 'restoreRecipeVersion').mockRejectedValue(new Error('network down'));

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);
            await chooseRowAction(user, 1, 'Restore this version');

            await vi.waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
            expect(versionsSpy).toHaveBeenCalledTimes(1);
            expect(recipeSpy).toHaveBeenCalledTimes(1);
        });
    });

    it('shows a busy status on the restoring row and busies every restore action', async () => {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipeVersions').mockResolvedValue([
            makeRecipeVersion({ versionNumber: 1 }),
            makeRecipeVersion({ versionNumber: 2 }),
            makeRecipeVersion({ versionNumber: 3 }),
        ]);
        vi.spyOn(client, 'getRecipeById').mockResolvedValue(makeRecipeDetail({ currentVersion: 3 }));
        vi.spyOn(client, 'restoreRecipeVersion').mockReturnValue(new Promise(() => {}));

        renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);
        await chooseRowAction(user, 1, 'Restore this version');

        expect(await screen.findByText('Restoring version 1…')).toBeInTheDocument();
        // Every row menu is unavailable while a restore is in flight (prevents a concurrent restore): the trigger
        // stays focusable and opens nothing, asserted on the restore call count.
        const other = screen.getByRole('button', { name: 'More actions for version 2' });
        expect(other).toHaveAttribute('aria-disabled', 'true');
        await user.click(other);
        expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
        expect(client.restoreRecipeVersion).toHaveBeenCalledTimes(1);
    });

    describe('back to recipe (V6 fold-in, W6 Task 5)', () => {
        it('renders a Back to recipe control while loading', () => {
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'listRecipeVersions').mockReturnValue(new Promise(() => {}));
            vi.spyOn(client, 'getRecipeById').mockReturnValue(new Promise(() => {}));

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);

            expect(screen.getAllByRole('link', { name: 'Back to recipe' }).length).toBeGreaterThan(0);
        });

        it('renders a Back to recipe control on error', async () => {
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'listRecipeVersions').mockRejectedValue(new Error('boom'));
            vi.spyOn(client, 'getRecipeById').mockResolvedValue(makeRecipeDetail());

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);

            expect(await screen.findByRole('alert')).toBeInTheDocument();
            expect(screen.getAllByRole('link', { name: 'Back to recipe' }).length).toBeGreaterThan(0);
        });

        it('navigates to the recipe from the loading state’s Back control', async () => {
            const user = userEvent.setup();
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'listRecipeVersions').mockReturnValue(new Promise(() => {}));
            vi.spyOn(client, 'getRecipeById').mockReturnValue(new Promise(() => {}));

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);
            await user.click(screen.getAllByRole('link', { name: 'Back to recipe' })[0] as HTMLElement);

            expect(pushMock).toHaveBeenCalledWith('/en-US/recipes/rec_1');
        });

        it('draws the SAME Back controls once the history has loaded as it did while loading — no second one', async () => {
            const pending = createFakeRecipeServiceClient();
            vi.spyOn(pending, 'listRecipeVersions').mockReturnValue(new Promise(() => {}));
            vi.spyOn(pending, 'getRecipeById').mockReturnValue(new Promise(() => {}));
            const { unmount } = renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, pending);
            const whileLoading = screen.getAllByRole('link', { name: 'Back to recipe' }).length;
            unmount();

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, readyTwoVersionsClient());
            await screen.findByText('Current version');

            expect(screen.getAllByRole('link', { name: 'Back to recipe' })).toHaveLength(whileLoading);
        });
    });

    describe('the pinned back bar', () => {
        it('loading: one bar, with one Back in it and the eyebrow in the header', () => {
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'listRecipeVersions').mockReturnValue(new Promise(() => {}));
            vi.spyOn(client, 'getRecipeById').mockReturnValue(new Promise(() => {}));

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);

            expectOneBackInBarAndOneInHeader('Back to recipe');
            expect(document.querySelectorAll('[data-condensed]')).toHaveLength(1);
        });

        it('error: one bar, and the alert holds Try again only', async () => {
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'listRecipeVersions').mockRejectedValue(new Error('boom'));
            vi.spyOn(client, 'getRecipeById').mockResolvedValue(makeRecipeDetail());

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);
            const alert = await screen.findByRole('alert');

            expectOneBackInBarAndOneInHeader('Back to recipe');
            expect(document.querySelectorAll('[data-condensed]')).toHaveLength(1);
            expect(within(alert).queryByRole('link', { hidden: true })).toBeNull();
        });

        it('settled: one bar, titled “Version history”, with Back going to the recipe', async () => {
            const user = userEvent.setup();

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, readyTwoVersionsClient());
            await screen.findByText('Current version');
            const { bar } = expectOneBackInBarAndOneInHeader('Back to recipe');

            expect(document.querySelectorAll('[data-condensed]')).toHaveLength(1);
            expect(bar.closest('[data-condensed]')?.querySelector('p')?.textContent).toBe('Version history');

            await user.click(bar);

            expect(pushMock).toHaveBeenCalledWith('/en-US/recipes/rec_1');
        });

        // One page names its parent the same at every width: the settled bar says whose history this is, by the recipe's title,
        // as the 840+ eyebrow already does (`pinnedBackBar.md` §6). Only the label text changes when the page settles.
        it('⛔ settled: the bar AND the eyebrow name the recipe by its title', async () => {
            const client = readyTwoVersionsClient();
            vi.spyOn(client, 'getRecipeById').mockResolvedValue(
                makeRecipeDetail({ currentVersion: 2, title: 'Slow-roasted lamb' }),
            );

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);
            await screen.findByText('Current version');
            const { bar, eyebrow } = expectOneBackInBarAndOneInHeader('Back to recipe');

            expect(bar.textContent).toBe('Slow-roasted lamb');
            expect(eyebrow.textContent).toBe('Slow-roasted lamb');
        });

        it('error: the bar says "Recipe", since the title is not known yet', async () => {
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'listRecipeVersions').mockRejectedValue(new Error('boom'));
            vi.spyOn(client, 'getRecipeById').mockResolvedValue(makeRecipeDetail({ title: 'Slow-roasted lamb' }));

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);
            await screen.findByRole('alert');

            expect(expectOneBackInBarAndOneInHeader('Back to recipe').bar.textContent).toBe('Recipe');
        });

        it('loading: the bar says "Recipe", since the title is not known yet', () => {
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'listRecipeVersions').mockReturnValue(new Promise(() => {}));
            vi.spyOn(client, 'getRecipeById').mockReturnValue(new Promise(() => {}));

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);

            expect(expectOneBackInBarAndOneInHeader('Back to recipe').bar.textContent).toBe('Recipe');
        });

        it('the eyebrow names the recipe as the parent while loading and on error', () => {
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'listRecipeVersions').mockReturnValue(new Promise(() => {}));
            vi.spyOn(client, 'getRecipeById').mockReturnValue(new Promise(() => {}));

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);

            expect(expectOneBackInBarAndOneInHeader('Back to recipe').eyebrow.textContent).toBe('Recipe');
        });
    });

    describe('preview (W6 Task 5)', () => {
        it("opens the preview modal with the row's version and the changed-from-current summary", async () => {
            const user = userEvent.setup();
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'listRecipeVersions').mockResolvedValue([
                makeRecipeVersion({ versionNumber: 1, snapshot: priorSnapshot }),
                makeRecipeVersion({ versionNumber: 2, snapshot: revisedSnapshot }),
            ]);
            vi.spyOn(client, 'getRecipeById').mockResolvedValue(makeRecipeDetail({ currentVersion: 2 }));

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);
            await chooseRowAction(user, 1, 'Preview');

            expect(screen.getByRole('dialog')).toBeInTheDocument();
            expect(screen.getByText('Version 1 Preview: Weeknight Pasta')).toBeInTheDocument();
            // v1 (previewed) vs v2 (current): the title differs, 0 ingredient changes, 1 step (instruction) changed — "1 step"
            // singular, never the ungrammatical "1 steps".
            expect(screen.getByText('Changed from current: Title, 1 step')).toBeInTheDocument();
        });

        it('Keep current version closes the modal without restoring', async () => {
            const user = userEvent.setup();
            const client = readyTwoVersionsClient();
            const restoreSpy = vi.spyOn(client, 'restoreRecipeVersion');

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);
            await chooseRowAction(user, 1, 'Preview');
            await user.click(screen.getByRole('button', { name: 'Keep current version' }));

            expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
            expect(restoreSpy).not.toHaveBeenCalled();
        });

        it('restores the previewed version and closes the modal on success', async () => {
            const user = userEvent.setup();
            const client = readyTwoVersionsClient();
            const restoreSpy = vi.spyOn(client, 'restoreRecipeVersion').mockResolvedValue({
                recipe: makeRecipeDetail({ currentVersion: 1 }),
                restoredFromVersion: 1,
                currentVersion: 1,
            });

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);
            await chooseRowAction(user, 1, 'Preview');
            await user.click(screen.getByRole('button', { name: 'Restore this version' }));

            expect(restoreSpy).toHaveBeenCalledWith('rec_1', 1);
            await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        });

        it('⛔ shows a refused restore INSIDE the preview, marks the refused line, and keeps the preview open', async () => {
            const user = userEvent.setup();
            const client = readyTwoVersionsClient();
            const v1 = makeRecipeVersion({ versionNumber: 1 });
            // Snapshot position 0 is the line with no binding and no saved name; position 1 restores fine.
            vi.spyOn(client, 'listRecipeVersions').mockResolvedValue([
                {
                    ...v1,
                    snapshot: {
                        ...v1.snapshot,
                        ingredients: [
                            {
                                id: 'ri_0',
                                recipeId: 'rec_1',
                                ingredientId: 'gone',
                                quantity: { kind: 'exact', value: 2 },
                                unit: 'tbsp',
                                sortOrder: 0,
                                isUserEntered: false,
                            },
                            {
                                id: 'ri_1',
                                recipeId: 'rec_1',
                                ingredientId: 'salt',
                                quantity: { kind: 'absent' },
                                unit: 'pinch',
                                sortOrder: 1,
                                ingredientName: 'Salt',
                                isUserEntered: false,
                            },
                        ],
                    },
                },
                makeRecipeVersion({ versionNumber: 2 }),
            ]);
            vi.spyOn(client, 'restoreRecipeVersion').mockRejectedValue(new VersionLineUnrestorableError([0]));

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);
            await chooseRowAction(user, 1, 'Preview');
            await user.click(screen.getByRole('button', { name: 'Restore this version' }));

            const dialog = screen.getByRole('dialog');

            await vi.waitFor(() =>
                expect(within(dialog).getByRole('alert').textContent).toBe(
                    'This version can’t be restored: one of its ingredients no longer exists, and this version didn’t save its name. It’s marked below. Nothing was changed.',
                ),
            );
            expect(within(dialog).getAllByText('(can’t be restored)')).toHaveLength(1);
            expect(within(dialog).getByText('(can’t be restored)').parentElement?.textContent).toContain(
                'Name not saved',
            );
            expect(within(dialog).getByText('pinch Salt').textContent).not.toContain('(can’t be restored)');
        });

        describe('previewed version absent from the refreshed history (B21)', () => {
            /** Seed a client whose history REFRESH drops the version currently being previewed — the real
             *  shape of this: a restore 409s, the container refetches the history (B17), and the retention
             *  window has meanwhile rolled the previewed version out of the newest-N list. The modal is left
             *  open pointing at a version that no longer exists. */
            function historyThatDropsVersionOneOnRefetch(): RecipeServiceClient {
                const client = createFakeRecipeServiceClient();
                vi.spyOn(client, 'listRecipeVersions')
                    .mockResolvedValueOnce([
                        makeRecipeVersion({ versionNumber: 1 }),
                        makeRecipeVersion({ versionNumber: 2 }),
                    ])
                    .mockResolvedValue([
                        makeRecipeVersion({ versionNumber: 2 }),
                        makeRecipeVersion({ versionNumber: 3 }),
                    ]);
                vi.spyOn(client, 'getRecipeById')
                    .mockResolvedValueOnce(makeRecipeDetail({ currentVersion: 2 }))
                    .mockResolvedValue(makeRecipeDetail({ currentVersion: 3 }));
                vi.spyOn(client, 'restoreRecipeVersion').mockRejectedValue(new VersionConflictError(3, 1));

                return client;
            }

            /** Open the preview on v1, then fire the restore whose 409 refetches a history without v1. */
            async function openPreviewThenLoseTheVersion(user: ReturnType<typeof userEvent.setup>): Promise<void> {
                const client = historyThatDropsVersionOneOnRefetch();
                renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);

                await chooseRowAction(user, 1, 'Preview');
                await user.click(screen.getByRole('button', { name: 'Restore this version' }));
                await vi.waitFor(() =>
                    expect(screen.queryByRole('button', { name: 'Restore this version' })).not.toBeInTheDocument(),
                );
            }

            it('says the version failed to load instead of spinning forever', async () => {
                const user = userEvent.setup();
                await openPreviewThenLoseTheVersion(user);

                const dialog = within(screen.getByRole('dialog'));

                expect(dialog.getByRole('alert')).toHaveTextContent('We couldn’t load that version.');
                // The defect: with `error` never wired, this state rendered the preview's progress affordance
                // — an unrecoverable spinner the modal had no way to escape into a failure.
                // Only the window's two empty regions may be a status in the dialog, the announcement slot and the
                // snackbar's outlet: a spinner with any label adds an entry and fails.
                expect(dialog.queryAllByRole('status').map((region) => region.textContent)).toEqual(['', '']);
            });

            it('still offers a way OUT — Keep current version closes the modal', async () => {
                const user = userEvent.setup();
                await openPreviewThenLoseTheVersion(user);

                await user.click(
                    within(screen.getByRole('dialog')).getByRole('button', { name: 'Keep current version' }),
                );

                expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
            });
        });

        it('shows the preview Restore action as busy while a restore-from-preview is in flight (no double-submit)', async () => {
            const user = userEvent.setup();
            const client = readyTwoVersionsClient();
            vi.spyOn(client, 'restoreRecipeVersion').mockReturnValue(new Promise(() => {}));

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);
            await chooseRowAction(user, 1, 'Preview');
            await user.click(screen.getByRole('button', { name: 'Restore this version' }));

            // REWRITTEN from `disabled`: the pressed control keeps focus while busy, and refuses a second restore.
            const restoring = screen.getByRole<HTMLButtonElement>('button', { name: 'Restoring…' });
            expect(restoring.disabled).toBe(false);
            expect(restoring).toHaveAttribute('aria-disabled', 'true');
            await user.click(restoring);
            expect(client.restoreRecipeVersion).toHaveBeenCalledTimes(1);
        });
    });

    describe('compare with current (§6.6)', () => {
        it('opens the compare panel for one version against the current one, through the row menu', async () => {
            const user = userEvent.setup();
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'listRecipeVersions').mockResolvedValue([
                makeRecipeVersion({ versionNumber: 1, snapshot: priorSnapshot }),
                makeRecipeVersion({ versionNumber: 2, snapshot: revisedSnapshot }),
            ]);
            vi.spyOn(client, 'getRecipeById').mockResolvedValue(makeRecipeDetail({ currentVersion: 2 }));

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);
            await chooseRowAction(user, 1, 'Compare with current');

            const panel = await screen.findByRole('dialog', { name: 'Version 1 and the current version' });
            expect(within(panel).getByText(priorSnapshot.title)).toBeInTheDocument();
            expect(within(panel).getByText(revisedSnapshot.title)).toBeInTheDocument();
        });

        it('closing the panel closes it, with no selection left behind', async () => {
            const user = userEvent.setup();
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'listRecipeVersions').mockResolvedValue([
                makeRecipeVersion({ versionNumber: 1, snapshot: priorSnapshot }),
                makeRecipeVersion({ versionNumber: 2, snapshot: revisedSnapshot }),
            ]);
            vi.spyOn(client, 'getRecipeById').mockResolvedValue(makeRecipeDetail({ currentVersion: 2 }));

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);
            await chooseRowAction(user, 1, 'Compare with current');
            await user.click(await screen.findByRole('button', { name: 'Close compare' }));

            await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        });
    });

    describe('restore says so, with Undo (§6.6)', () => {
        it('shows "Restored version 1." after a restore, and Undo restores the version that was current', async () => {
            const user = userEvent.setup();
            const client = readyTwoVersionsClient();
            const restoreSpy = vi.spyOn(client, 'restoreRecipeVersion').mockResolvedValue({
                recipe: makeRecipeDetail({ currentVersion: 3 }),
                restoredFromVersion: 1,
                currentVersion: 3,
            });

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);
            await chooseRowAction(user, 1, 'Restore this version');

            expect(await screen.findByText('Restored version 1.')).toBeInTheDocument();
            await user.click(screen.getByRole('button', { name: 'Undo' }));

            await vi.waitFor(() => expect(restoreSpy).toHaveBeenLastCalledWith('rec_1', 2));
        });

        // D12: Undo is itself a restore, which used to say "Restored version 2." with ANOTHER Undo — an undo loop. The
        // restore an Undo makes says what happened and offers nothing: the cook who wants the other version has the
        // history in front of them.
        it('says what an Undo restored, and offers no second Undo', async () => {
            const user = userEvent.setup();
            const client = readyTwoVersionsClient();
            vi.spyOn(client, 'restoreRecipeVersion').mockResolvedValue({
                recipe: makeRecipeDetail({ currentVersion: 3 }),
                restoredFromVersion: 1,
                currentVersion: 3,
            });

            renderVersions(<RecipeVersionsContainer recipeId="rec_1" />, client);
            await chooseRowAction(user, 1, 'Restore this version');
            await user.click(await screen.findByRole('button', { name: 'Undo' }));

            expect(await screen.findByText('Restored version 2.')).toBeInTheDocument();
            expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
        });
    });
});
