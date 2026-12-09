/**
 * {@link useRecipeDetailController} — the recipe page's decisions, run over the REAL recipe-service hooks and a
 * network-guarded fake client. These are the logic-level cases, written once for both apps. (The render cases are in
 * `web/tests/components/recipes/RecipeDetailContainer.test.tsx` and
 * `mobile/tests/screens/RecipeDetailScreen.native.test.tsx`, which still drive the whole page through this hook.)
 *
 * The viewer is the session claim's `external_id`, else the profile's `user.id` (owner ruling 2026-10-16).
 */
import { isCookable } from '@kitchensink/cooking-core';
import { RecipeSourceType, RecipeStatus, RecipeVisibility, type RecipeDetail } from '@kitchensink/recipe-core';
import {
    InvalidVisibilityError,
    PrivateFoodsOnPublicRecipeError,
    PrivateSlotsFullError,
    SourceLockedError,
} from '@kitchensink/recipe-service-client';
import { RecipeServiceProvider, recipeServiceKeys } from '@kitchensink/recipe-service-client/hooks';
import { createFakeRecipeServiceClient } from '@kitchensink/recipe-service-client/testing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { recipeActionMessages } from '../../actions/messages.js';
import { makeIngredientView, makeRecipeDetail } from '../../__fixtures__/index.js';
import { CookMarksProvider } from '../CookMarksProvider.js';
import { memoryCookMarksBackend } from '../cookMarksStore.js';
import { useCookMarks, type CookMarksBinding } from '../useCookMarks.js';
import {
    useRecipeDetailController,
    type RecipeDetailNav,
    type RecipeDetailProfile,
} from '../useRecipeDetailController.js';

afterEach(cleanup);

const OWNER = 'usr_owner';

/** A settled profile read for `userId`, with the given paid-feature state. */
const settledProfile = (
    userId: string | undefined,
    paidFeatures: 'granted' | 'upsell' | 'hidden' = 'upsell',
): RecipeDetailProfile => ({
    status: 'success',
    isLoading: false,
    data: userId === undefined ? undefined : ({ user: { id: userId }, account: { paidFeatures } } as never),
});

const profileInFlight: RecipeDetailProfile = { status: 'pending', isLoading: true, data: undefined };

interface Mounted {
    readonly result: { readonly current: ReturnType<typeof useRecipeDetailController> };
    readonly nav: { [K in keyof RecipeDetailNav]: ReturnType<typeof vi.fn> };
    readonly client: ReturnType<typeof createFakeRecipeServiceClient>;
    /** The cook's marks on the recipe, read through a second binding on the same provider. */
    readonly marks: { readonly current: CookMarksBinding | undefined };
    /**
     * The controller's value from the latest RENDER. `result.current` is set in renderHook's own effect, which runs after
     * the controller's effects, so an effect-driven callback reads the previous render there; this reads the committed one.
     */
    readonly rendered: { readonly current: ReturnType<typeof useRecipeDetailController> | undefined };
    /** What the controller reported to the error seam. */
    readonly reportError: ReturnType<typeof vi.fn>;
    /** The host re-reading the recipe (its query cache took the server's answer): the page renders with this one. */
    readonly showRecipe: (next: Partial<RecipeDetail>) => void;
}

function mount(
    over: {
        readonly recipe?: Partial<RecipeDetail>;
        readonly sessionClaims?: unknown;
        readonly profile?: RecipeDetailProfile;
        readonly finishRefused?: boolean;
        readonly refusalArrived?: boolean;
        readonly onFinishRefusalSeen?: () => void;
        /** A write of this recipe is on the wire (the host's `SyncQueue.entityInFlight`). Defaults to idle. */
        readonly saving?: boolean;
        /** What the server says about the cook's private slots (ADR-0073). Defaults to a slot free. */
        readonly slots?: { readonly used: number; readonly limit: number } | 'unlimited';
        /** The host's connectivity reading. Defaults to online. */
        readonly offline?: boolean;
    } = {},
): Mounted {
    const client = createFakeRecipeServiceClient();
    const slots = over.slots ?? { used: 3, limit: 50 };

    vi.spyOn(client, 'getPrivateSlots').mockResolvedValue(
        slots === 'unlimited' ? { kind: 'unlimited' } : { kind: 'limited', ...slots },
    );
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const backend = memoryCookMarksBackend();
    const marks: { current: CookMarksBinding | undefined } = { current: undefined };
    const nav = { onVersions: vi.fn(), onCloned: vi.fn(), onDeleted: vi.fn(), onOpenFood: vi.fn() };
    const reportError = vi.fn();
    const rendered: { current: ReturnType<typeof useRecipeDetailController> | undefined } = { current: undefined };
    const wrapper = ({ children }: { readonly children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
            <RecipeServiceProvider client={client}>
                <CookMarksProvider subject="user_test" backend={backend}>
                    {children}
                </CookMarksProvider>
            </RecipeServiceProvider>
        </QueryClientProvider>
    );
    // One recipe object: the page's marks binding and the controller read the same stored lines.
    const recipe = makeRecipeDetail({
        id: 'rec_1',
        ownerId: OWNER,
        visibility: RecipeVisibility.PUBLIC,
        ingredients: [makeIngredientView({ ingredientId: 'line_a', name: 'Flour' })],
        ...over.recipe,
    });
    const { result, rerender } = renderHook(
        (shown: RecipeDetail) => {
            marks.current = useCookMarks('rec_1', shown.ingredients);

            rendered.current = useRecipeDetailController({
                id: 'rec_1',
                recipe: shown,
                sessionClaims: over.sessionClaims,
                profile: over.profile ?? settledProfile(undefined),
                finishRefused: over.finishRefused ?? false,
                saving: over.saving ?? false,
                offline: over.offline ?? false,
                reportError,
                ...(over.refusalArrived === undefined ? {} : { refusalArrived: over.refusalArrived }),
                ...(over.onFinishRefusalSeen === undefined ? {} : { onFinishRefusalSeen: over.onFinishRefusalSeen }),
                nav,
            });

            return rendered.current;
        },
        { wrapper, initialProps: recipe },
    );

    return {
        result,
        nav,
        client,
        marks,
        rendered,
        reportError,
        showRecipe: (next) => {
            rerender({ ...recipe, ...next });
        },
    };
}

describe('useRecipeDetailController — who the viewer is', () => {
    it('reads the viewer from the session claim', () => {
        const { result } = mount({ sessionClaims: { external_id: OWNER }, profile: settledProfile('usr_other') });

        expect(result.current.viewerIsOwner).toBe(true);
    });

    it('falls back to the profile when the claim is absent', () => {
        const { result } = mount({ sessionClaims: {}, profile: settledProfile(OWNER) });

        expect(result.current.viewerIsOwner).toBe(true);
    });

    it('treats a viewer nothing names as a non-owner, ready once the profile has settled', () => {
        const { result } = mount({ profile: settledProfile(undefined) });

        expect(result.current.viewerIsOwner).toBe(false);
        expect(result.current.ready).toBe(true);
    });

    it('is not ready while nothing names the viewer and the profile is in flight', () => {
        expect(mount({ profile: profileInFlight }).result.current.ready).toBe(false);
    });

    it('is ready at once when the claim names the viewer, though the profile is in flight', () => {
        const { result } = mount({ sessionClaims: { external_id: OWNER }, profile: profileInFlight });

        expect(result.current.ready).toBe(true);
        expect(result.current.viewerIsOwner).toBe(true);
    });
});

describe('useRecipeDetailController — the action row and the ⋯ menu', () => {
    // REWRITTEN for ADR-0073: with no paid features known, Make private used to be withheld. A recipe the cook wrote is a
    // slot, not a Pro feature, so it is offered between Version history and Delete.
    it('offers the owner Edit, and Version history, Make private then Delete in the menu', () => {
        const { result } = mount({ sessionClaims: { external_id: OWNER } });

        expect(result.current.primary).toBe('edit');
        expect(result.current.menu?.items.map((item) => item.id)).toEqual(['versions', 'makePrivate']);
        expect(result.current.menu?.destructiveItem?.id).toBe('delete');
    });

    it('offers another cook Save a copy of a public recipe, and no menu while they have no marks', () => {
        const { result } = mount({ sessionClaims: { external_id: 'usr_other' } });

        expect(result.current.primary).toBe('saveCopy');
        expect(result.current.menu).toBeUndefined();
    });

    it('offers another cook nothing to copy on a private recipe', () => {
        const { result } = mount({
            sessionClaims: { external_id: 'usr_other' },
            recipe: { visibility: RecipeVisibility.PRIVATE },
        });

        expect(result.current.primary).toBeUndefined();
    });

    it('offers Make public on a private recipe of the owner', () => {
        const { result } = mount({
            sessionClaims: { external_id: OWNER },
            recipe: { visibility: RecipeVisibility.PRIVATE },
        });

        expect(result.current.menu?.items.map((item) => item.id)).toEqual(['versions', 'makePublic']);
    });

    // REWRITTEN for ADR-0073. It said Make private is offered under granted and upsell and not under hidden: the paid
    // features alone decided. A free cook's own (or book, or paid-site) recipe is now under the SLOTS rule, so Make private
    // is offered whatever the paid features say. REWRITTEN again for ADR-0077 section 6: an imported public-web recipe is
    // under the slots rule too.
    it.each(['granted', 'upsell', 'hidden'] as const)(
        'offers Make private on a recipe the cook wrote under %s: it is a slot, not a Pro feature',
        (paid) => {
            const { result } = mount({ sessionClaims: { external_id: OWNER }, profile: settledProfile(OWNER, paid) });

            expect(result.current.menu?.items.some((item) => item.id === 'makePrivate')).toBe(true);
        },
    );

    it.each(['granted', 'upsell', 'hidden'] as const)(
        'offers Make private on an imported public-web recipe under %s: it is a slot, not a Pro feature',
        (paid) => {
            const { result } = mount({
                sessionClaims: { external_id: OWNER },
                profile: settledProfile(OWNER, paid),
                recipe: { sourceType: RecipeSourceType.IMPORTED_PUBLIC },
            });

            expect(result.current.menu?.items.some((item) => item.id === 'makePrivate')).toBe(true);
        },
    );

    it('offers Make private while the profile is in flight, on a recipe the cook wrote and on an imported public-web one', () => {
        const wrote = mount({ sessionClaims: { external_id: OWNER }, profile: profileInFlight });
        const web = mount({
            sessionClaims: { external_id: OWNER },
            profile: profileInFlight,
            recipe: { sourceType: RecipeSourceType.IMPORTED_PUBLIC },
        });

        expect(wrote.result.current.menu?.items.map((item) => item.id)).toEqual(['versions', 'makePrivate']);
        expect(web.result.current.menu?.items.map((item) => item.id)).toEqual(['versions', 'makePrivate']);
    });

    it('⛔ Make private with every slot used still SENDS the write: the server, not the count, says no', async () => {
        const { result, client } = mount({
            sessionClaims: { external_id: OWNER },
            profile: settledProfile(OWNER, 'upsell'),
            slots: { used: 50, limit: 50 },
        });
        const setVisibility = vi
            .spyOn(client, 'setRecipeVisibility')
            .mockRejectedValue(new PrivateSlotsFullError(50, 50));

        // Wait for the count to land: full is KNOWN, and the request must still go out.
        await waitFor(() => expect(client.getPrivateSlots).toHaveBeenCalled());
        await waitFor(() => {
            act(() => result.current.menu?.items.find((item) => item.id === 'makePrivate')?.onSelect());
            expect(setVisibility).toHaveBeenCalled();
        });
        await waitFor(() => {
            expect(result.current.visibilityNotice).toEqual({
                kind: 'moment',
                text: 'Not available. All 50 of your private slots are in use.',
            });
        });
    });

    it('Make public on a private recipe of a cook with slots asks first, in the "frees a slot" words', async () => {
        const { result } = mount({
            sessionClaims: { external_id: OWNER },
            profile: settledProfile(OWNER, 'upsell'),
            recipe: { visibility: RecipeVisibility.PRIVATE },
        });

        await waitFor(() => expect(result.current.dialogs.makePublic.consequence).toBeDefined());
        await waitFor(() => {
            act(() => result.current.menu?.items.find((item) => item.id === 'makePublic')?.onSelect());
            expect(result.current.dialogs.makePublic).toMatchObject({ open: true, consequence: 'frees' });
        });
    });

    // REWRITTEN: the menu used to offer Make public on a book recipe and rely on the dialog saying nothing. A book or
    // paid-site recipe can never be public (004 FR-014a), so the entry is not offered at all.
    it.each([RecipeSourceType.IMPORTED_PHYSICAL, RecipeSourceType.IMPORTED_PAID])(
        '⛔ offers NO Make public on a private %s recipe: it can never go public',
        async (sourceType) => {
            const { result, client } = mount({
                sessionClaims: { external_id: OWNER },
                profile: settledProfile(OWNER, 'upsell'),
                recipe: { visibility: RecipeVisibility.PRIVATE, sourceType },
            });

            await waitFor(() => expect(client.getPrivateSlots).toHaveBeenCalled());
            await act(async () => {
                await new Promise((resolve) => setTimeout(resolve, 20));
            });

            expect(result.current.menu?.items.map((item) => item.id)).toEqual(['versions']);
            expect(result.current.dialogs.makePublic.open).toBe(false);
        },
    );

    it.each([RecipeSourceType.USER_CREATED, RecipeSourceType.IMPORTED_PUBLIC])(
        'still offers Make public on a private %s recipe',
        (sourceType) => {
            const { result } = mount({
                sessionClaims: { external_id: OWNER },
                profile: settledProfile(OWNER, 'upsell'),
                recipe: { visibility: RecipeVisibility.PRIVATE, sourceType },
            });

            expect(result.current.menu?.items.map((item) => item.id)).toContain('makePublic');
        },
    );

    // REWRITTEN for ADR-0095: Make public used to go straight through when there was nothing to free. It now always opens a
    // dialog, because the passive line the confirmation records must be on screen when the cook confirms. The dialog's body
    // is the line itself (`confirm`), and the write carries the confirmation.
    it('Pro (nothing to free) still asks first: the dialog says the passive line, and confirming sends it', async () => {
        const { result, client } = mount({
            sessionClaims: { external_id: OWNER },
            profile: settledProfile(OWNER, 'granted'),
            recipe: { visibility: RecipeVisibility.PRIVATE },
            slots: 'unlimited',
        });
        const setVisibility = vi
            .spyOn(client, 'setRecipeVisibility')
            .mockResolvedValue(makeRecipeDetail({ id: 'rec_1', visibility: RecipeVisibility.PUBLIC }));

        await waitFor(() => expect(client.getPrivateSlots).toHaveBeenCalled());
        await waitFor(() => {
            act(() => result.current.menu?.items.find((item) => item.id === 'makePublic')?.onSelect());
            expect(result.current.dialogs.makePublic).toMatchObject({ open: true, consequence: 'confirm' });
        });
        expect(setVisibility).not.toHaveBeenCalled();

        await act(async () => {
            result.current.dialogs.makePublic.onConfirm();
        });

        expect(setVisibility).toHaveBeenCalledWith('rec_1', RecipeVisibility.PUBLIC, {
            publicConfirmation: { version: 'publicConfirm.v1', locale: 'en' },
        });
    });

    it('offers Clear checks once the cook has marked something, and clears them', () => {
        const { result, marks } = mount({ sessionClaims: { external_id: 'usr_other' } });

        expect(result.current.menu).toBeUndefined();

        act(() => marks.current?.toggleLine(0));

        expect(result.current.menu?.items.map((item) => item.id)).toEqual(['clearChecks']);

        act(() => result.current.menu?.items[0]?.onSelect());

        expect(result.current.menu).toBeUndefined();
    });

    it('sends the owner to Version history through the port', () => {
        const { result, nav } = mount({ sessionClaims: { external_id: OWNER } });

        act(() => result.current.menu?.items[0]?.onSelect());

        expect(nav.onVersions).toHaveBeenCalledTimes(1);
    });
});

/**
 * Owner ruling 2026-10-17, "Don't allow users to delete while saving": while a write of the recipe is on the wire (the
 * editor left with a checkpoint in flight) the menu's Delete and the open confirm's Delete are unavailable, each saying
 * why, and they work again once the host reports the write settled.
 */
describe('useRecipeDetailController — Delete while the recipe is saving', () => {
    const OWNER_VIEW = { sessionClaims: { external_id: OWNER } };

    it('⛔ the menu`s Delete is unavailable with the reason "Saving…", and the confirm`s Delete too', () => {
        const { result } = mount({ ...OWNER_VIEW, saving: true });

        expect(result.current.menu?.destructiveItem?.unavailable).toBe('Saving…');
        expect(result.current.dialogs.delete.unavailable).toBe('Saving…');
    });

    it('⛔ choosing Delete while saving does not open the confirm', () => {
        const { result } = mount({ ...OWNER_VIEW, saving: true });

        act(() => result.current.menu?.destructiveItem?.onSelect());

        expect(result.current.dialogs.delete.open).toBe(false);
    });

    it('⛔ a confirm confirmed while saving deletes nothing', () => {
        const { result, client, nav } = mount({ ...OWNER_VIEW, saving: true });
        const deleteRecipe = vi.spyOn(client, 'deleteRecipe').mockResolvedValue(undefined);

        act(() => result.current.dialogs.delete.onConfirm());

        expect(deleteRecipe).not.toHaveBeenCalled();
        expect(nav.onDeleted).not.toHaveBeenCalled();
    });

    it('⛔ available when nothing is being saved', () => {
        const { result } = mount({ ...OWNER_VIEW, saving: false });

        expect(result.current.menu?.destructiveItem?.unavailable).toBeUndefined();
        expect(result.current.dialogs.delete.unavailable).toBeUndefined();
    });
});

describe('useRecipeDetailController — Save a copy and delete', () => {
    it('opens the copy through the port once the clone lands', async () => {
        const { result, nav, client } = mount({ sessionClaims: { external_id: 'usr_other' } });
        vi.spyOn(client, 'cloneRecipe').mockResolvedValue(makeRecipeDetail({ id: 'copy_1' }));

        act(() => result.current.clone.run());

        await waitFor(() => expect(nav.onCloned).toHaveBeenCalledWith('copy_1'));
    });

    it('reports the delete through the port, and only after it succeeded', async () => {
        const { result, nav, client } = mount({ sessionClaims: { external_id: OWNER } });
        const deleteRecipe = vi.spyOn(client, 'deleteRecipe').mockResolvedValue(undefined);

        act(() => result.current.menu?.destructiveItem?.onSelect());
        expect(result.current.dialogs.delete.open).toBe(true);
        expect(nav.onDeleted).not.toHaveBeenCalled();

        act(() => result.current.dialogs.delete.onConfirm());

        await waitFor(() => expect(nav.onDeleted).toHaveBeenCalledTimes(1));
        expect(deleteRecipe).toHaveBeenCalledWith('rec_1');
    });

    // ⛔ The dialog closes before the screen is left, so its busy confirm is not restyled on a screen that is closing
    // (`useLeaveWhenClosed` says why; CI run 39668114177 saw it as an Android crash). Collection delete does the same.
    it('closes the delete dialog before it leaves the recipe', async () => {
        const { result, nav, client, rendered } = mount({ sessionClaims: { external_id: OWNER } });
        vi.spyOn(client, 'deleteRecipe').mockResolvedValue(undefined);
        const dialogOpenWhenLeaving: boolean[] = [];

        nav.onDeleted.mockImplementation(() => {
            dialogOpenWhenLeaving.push(rendered.current?.dialogs.delete.open ?? true);
        });

        act(() => result.current.menu?.destructiveItem?.onSelect());
        act(() => result.current.dialogs.delete.onConfirm());

        await waitFor(() => expect(nav.onDeleted).toHaveBeenCalledTimes(1));
        expect(dialogOpenWhenLeaving).toEqual([false]);
    });

    it('keeps the dialog up and says the delete failed when the write is refused', async () => {
        const { result, nav, client } = mount({ sessionClaims: { external_id: OWNER } });
        vi.spyOn(client, 'deleteRecipe').mockRejectedValue(new Error('network down'));

        act(() => result.current.menu?.destructiveItem?.onSelect());
        act(() => result.current.dialogs.delete.onConfirm());

        await waitFor(() => expect(result.current.dialogs.delete.error).toBe(true));
        expect(result.current.dialogs.delete.open).toBe(true);
        expect(nav.onDeleted).not.toHaveBeenCalled();
    });

    it('closes the delete dialog on cancel', () => {
        const { result } = mount({ sessionClaims: { external_id: OWNER } });

        act(() => result.current.menu?.destructiveItem?.onSelect());
        act(() => result.current.dialogs.delete.onCancel());

        expect(result.current.dialogs.delete.open).toBe(false);
    });

    it('shows the owner-only dialogs to the owner and no one else', () => {
        expect(mount({ sessionClaims: { external_id: OWNER } }).result.current.dialogs.viewerIsOwner).toBe(true);
        expect(mount({ sessionClaims: { external_id: 'usr_other' } }).result.current.dialogs.viewerIsOwner).toBe(false);
    });
});

describe('useRecipeDetailController — the rating block', () => {
    it('gives the owner the read-only aggregate (Sc8)', () => {
        expect(mount({ sessionClaims: { external_id: OWNER } }).result.current.rating.mode).toBe('own');
    });

    it('gives everyone else the input, pre-selected to their own rating', () => {
        const { result } = mount({ sessionClaims: { external_id: 'usr_other' }, recipe: { viewerRating: 4 } });

        expect(result.current.rating.mode).toBe('rate');
        expect(result.current.rating.selectedStars).toBe(4);
    });

    it('fails SAFE for a viewer nothing names: they are offered the input, never an inverted gate', () => {
        expect(mount().result.current.rating.mode).toBe('rate');
    });

    it('names a failed rating write "not available" for a 404 and generic otherwise', async () => {
        const { NotFoundError } = await import('@kitchensink/recipe-service-client');
        const { result, client } = mount({ sessionClaims: { external_id: 'usr_other' } });
        vi.spyOn(client, 'setRecipeRating').mockRejectedValue(new NotFoundError('gone'));

        act(() => result.current.rating.onRate(3));

        await waitFor(() => expect(result.current.rating.error).toBe('notAvailable'));
    });
});

describe('useRecipeDetailController — the visibility notice', () => {
    // REWRITTEN for ADR-0073 and again for ADR-0077 section 6: a withheld Private is confirmed against the refusal the page
    // KNOWS for this recipe, which is "every slot used" for every recipe, an imported public-web one included. A free cook
    // with a slot free is not refused, so a forged claim says nothing to them.
    it('says a withheld Private only for the owner of a public recipe whose Private is known refused', async () => {
        const web = { sourceType: RecipeSourceType.IMPORTED_PUBLIC };
        const refused = mount({
            sessionClaims: { external_id: OWNER },
            profile: settledProfile(OWNER, 'hidden'),
            recipe: web,
            finishRefused: true,
            slots: { used: 50, limit: 50 },
        });
        const forged = mount({
            sessionClaims: { external_id: 'usr_other' },
            profile: settledProfile('usr_other', 'hidden'),
            recipe: web,
            finishRefused: true,
            slots: { used: 50, limit: 50 },
        });

        await waitFor(() => expect(refused.result.current.visibilityNotice).toBeDefined());
        expect(forged.result.current.visibilityNotice).toBeUndefined();
    });

    it('⛔ says nothing to a free cook with a slot free who followed a forged claim: their Private was not refused', async () => {
        const { result, client } = mount({
            sessionClaims: { external_id: OWNER },
            profile: settledProfile(OWNER, 'hidden'),
            finishRefused: true,
        });

        await waitFor(() => expect(client.getPrivateSlots).toHaveBeenCalled());
        await waitFor(() => expect(result.current.visibilityNotice).toBeUndefined());
    });

    it('says the slots sentence for a withheld Private when every slot is known used', async () => {
        const { result } = mount({
            sessionClaims: { external_id: OWNER },
            profile: settledProfile(OWNER, 'upsell'),
            finishRefused: true,
            slots: { used: 50, limit: 50 },
        });

        await waitFor(() => {
            expect(result.current.visibilityNotice).toEqual({
                kind: 'moment',
                text: 'Not available. All 50 of your private slots are in use.',
            });
        });
    });
});

// hiddenViews AE1/AE2/AE3c/AE4: the page asks `chipOf` first, so the owner line follows the chip and nothing else.
describe('useRecipeDetailController — the Hidden line (hiddenViews U5)', () => {
    const HIDDEN = (hiddenReason: string, over: Partial<RecipeDetail> = {}) => ({
        sessionClaims: { external_id: OWNER },
        profile: settledProfile(OWNER, 'upsell'),
        recipe: { visibility: RecipeVisibility.PUBLIC, hiddenReason, ...over },
    });
    const line = (key: 'heldSource' | 'sourceCorrected') => ({
        kind: 'standing',
        reason: 'hidden',
        text: recipeActionMessages.en.visibility.hiddenReason[key],
    });

    it.each(['heldSource', 'sourceCorrected'] as const)(
        'the owner of a public recipe hidden as %s gets its line',
        (key) => {
            expect(mount(HIDDEN(key)).result.current.visibilityNotice).toEqual(line(key));
        },
    );

    it('says no line for `other` or a reason this app does not know: the chip alone', () => {
        expect(mount(HIDDEN('other')).result.current.visibilityNotice).toBeUndefined();
        expect(mount(HIDDEN('fromTheFuture')).result.current.visibilityNotice).toBeUndefined();
    });

    it('says no line for a draft (its chip is Draft) or after Make private (its chip is Private)', () => {
        expect(
            mount(HIDDEN('heldSource', { status: RecipeStatus.DRAFT })).result.current.visibilityNotice,
        ).toBeUndefined();
        expect(
            mount(HIDDEN('heldSource', { visibility: RecipeVisibility.PRIVATE })).result.current.visibilityNotice,
        ).toBeUndefined();
    });

    it('says nothing to another cook, whatever the item carries', () => {
        const other = { ...HIDDEN('heldSource'), sessionClaims: { external_id: 'usr_other' } };

        expect(mount(other).result.current.visibilityNotice).toBeUndefined();
    });

    it('never announces the line: a hold that appears or clears on refetch is not a change the cook made', () => {
        const { result } = mount(HIDDEN('heldSource'));

        expect(result.current.visibilityNotice).toEqual(line('heldSource'));
        expect(result.current.visibilityAnnouncement).toBeUndefined();
    });
});

describe('useRecipeDetailController — the refusal claim seen once the body can mount', () => {
    it('reports an arrived claim once, when the claim made the page ready', () => {
        const onFinishRefusalSeen = vi.fn();

        mount({
            sessionClaims: { external_id: OWNER },
            profile: profileInFlight,
            refusalArrived: true,
            onFinishRefusalSeen,
        });

        expect(onFinishRefusalSeen).toHaveBeenCalledTimes(1);
    });

    it('does not report it while the page is not ready', () => {
        const onFinishRefusalSeen = vi.fn();

        mount({ profile: profileInFlight, refusalArrived: true, onFinishRefusalSeen });

        expect(onFinishRefusalSeen).not.toHaveBeenCalled();
    });

    it('does not report a claim that never arrived', () => {
        const onFinishRefusalSeen = vi.fn();

        mount({ sessionClaims: { external_id: OWNER }, onFinishRefusalSeen });

        expect(onFinishRefusalSeen).not.toHaveBeenCalled();
    });
});

describe('useRecipeDetailController — Make public refused for a private food (private foods spec F3, section 7)', () => {
    const LINES = [{ sortOrder: 1, foodId: 'food_spice' }];
    const privateRecipe = {
        visibility: RecipeVisibility.PRIVATE,
        ingredients: [
            {
                ingredientId: 'i0',
                name: 'Salt',
                quantity: { kind: 'exact', value: 1 },
                isUserEntered: false,
                foodId: 'food_salt',
            },
            {
                ingredientId: 'i1',
                name: 'My spice mix',
                quantity: { kind: 'exact', value: 2 },
                unit: 'tbsp',
                isUserEntered: false,
                foodId: 'food_spice',
            },
        ],
    } as unknown as Partial<RecipeDetail>;

    async function refused() {
        const mounted = mount({
            recipe: privateRecipe,
            sessionClaims: { external_id: OWNER },
            profile: settledProfile(OWNER, 'upsell'),
        });
        vi.spyOn(mounted.client, 'setRecipeVisibility').mockRejectedValue(new PrivateFoodsOnPublicRecipeError(LINES));

        act(() => mounted.result.current.menu?.items.find((item) => item.id === 'makePublic')?.onSelect());
        await act(async () => {
            mounted.result.current.dialogs.makePublic.onConfirm();
        });

        return mounted;
    }

    it('⛔ names the refused lines, matched to the recipe’s own lines by food', async () => {
        const { result } = await refused();

        await waitFor(() =>
            expect(result.current.dialogs.privateFoods?.lines).toEqual([
                { rowId: 'i1', foodId: 'food_spice', amount: '2 tbsp', words: 'My spice mix' },
            ]),
        );
    });

    it('is not the generic failure: the make-public confirm shows no "try again" for it', async () => {
        const { result } = await refused();

        await waitFor(() => expect(result.current.dialogs.privateFoods).toBeDefined());
        expect(result.current.dialogs.makePublic.error).toBe(false);
        expect(result.current.visibilityNotice).toBeUndefined();
    });

    it('opens a food through the app, and closing forgets the refusal', async () => {
        const { result, nav } = await refused();

        await waitFor(() => expect(result.current.dialogs.privateFoods).toBeDefined());
        result.current.dialogs.privateFoods?.onOpenFood('food_spice');
        expect(nav.onOpenFood).toHaveBeenCalledWith('food_spice');
        act(() => result.current.dialogs.privateFoods?.onClose());
        await waitFor(() => expect(result.current.dialogs.privateFoods).toBeUndefined());
    });

    it('has no refusal when nothing was refused', () => {
        const { result } = mount({ sessionClaims: { external_id: OWNER }, profile: settledProfile(OWNER) });

        expect(result.current.dialogs.privateFoods).toBeUndefined();
    });
});

/**
 * ADR-0095: Make public on a recipe that owes a statement asks where it is from, in a sheet; a held recipe offers no Make
 * public at all; offline is a reason, not a dead row; and each reason a `400 INVALID_VISIBILITY` names is answered once.
 */
describe('useRecipeDetailController — where the recipe is from (ADR-0095)', () => {
    const owner = {
        sessionClaims: { external_id: OWNER },
        profile: settledProfile(OWNER, 'upsell'),
    };
    const PRIVATE = { visibility: RecipeVisibility.PRIVATE };
    const makePublicItem = (mounted: Mounted) =>
        mounted.result.current.menu?.items.find((item) => item.id === 'makePublic');

    it('opens the statement sheet, not the confirm, when the server says a statement is owed', () => {
        const mounted = mount({ ...owner, recipe: { ...PRIVATE, publicNeedsStatement: true } });

        act(() => makePublicItem(mounted)?.onSelect());

        expect(mounted.result.current.dialogs.statement.open).toBe(true);
        expect(mounted.result.current.dialogs.statement.view.options.map((option) => option.id)).toEqual([
            'authored',
            'publicWeb',
            'paidSite',
            'book',
            'fromPerson',
        ]);
        expect(mounted.result.current.dialogs.statement.view.confirmLabel).toBe('Make public');
        expect(mounted.result.current.dialogs.statement.view.dismissLabel).toBe('Cancel');
        expect(mounted.result.current.dialogs.statement.view.body).toBe(
            'Part of this recipe was pasted in. Before it goes public, tell us where it’s from.',
        );
        expect(mounted.result.current.dialogs.makePublic.open).toBe(false);
    });

    it('opens the confirm, not the sheet, when nothing is owed', () => {
        const mounted = mount({ ...owner, recipe: { ...PRIVATE, publicNeedsStatement: false } });

        act(() => makePublicItem(mounted)?.onSelect());

        expect(mounted.result.current.dialogs.statement.open).toBe(false);
        expect(mounted.result.current.dialogs.makePublic.open).toBe(true);
    });

    it('"I wrote this" sends public with the statement and NO separate confirmation, and closes on success', async () => {
        const mounted = mount({ ...owner, recipe: { ...PRIVATE, publicNeedsStatement: true } });
        const setVisibility = vi
            .spyOn(mounted.client, 'setRecipeVisibility')
            .mockResolvedValue(makeRecipeDetail({ id: 'rec_1', visibility: RecipeVisibility.PUBLIC }));

        act(() => makePublicItem(mounted)?.onSelect());
        act(() => mounted.result.current.dialogs.statement.dispatch({ type: 'choose', answer: 'authored' }));
        await act(async () => mounted.result.current.dialogs.statement.onConfirm());

        expect(setVisibility).toHaveBeenCalledWith('rec_1', RecipeVisibility.PUBLIC, {
            statement: { kind: 'authored', wording: { version: 'statementAuthored.v1', locale: 'en' } },
        });
        await waitFor(() => expect(mounted.result.current.dialogs.statement.open).toBe(false));
    });

    it('a third-party answer sends PRIVATE with its statement', async () => {
        const mounted = mount({ ...owner, recipe: { ...PRIVATE, publicNeedsStatement: true } });
        const setVisibility = vi
            .spyOn(mounted.client, 'setRecipeVisibility')
            .mockResolvedValue(makeRecipeDetail({ id: 'rec_1', visibility: RecipeVisibility.PRIVATE }));

        act(() => makePublicItem(mounted)?.onSelect());
        act(() => mounted.result.current.dialogs.statement.dispatch({ type: 'choose', answer: 'fromPerson' }));
        await act(async () => mounted.result.current.dialogs.statement.onConfirm());

        expect(setVisibility).toHaveBeenCalledWith('rec_1', RecipeVisibility.PRIVATE, {
            statement: { kind: 'fromPerson', wording: { version: 'statementFromPerson.v2', locale: 'en' } },
        });
    });

    // 004-FR-014a (#374): the paid-website answer is one private write, the sheet closes, and a saved paid-site recipe is never offered Public.
    it('the paid-website answer sends PRIVATE with its citation in one write, closes the sheet, and shows no refusal text', async () => {
        const mounted = mount({ ...owner, recipe: { ...PRIVATE, publicNeedsStatement: true } });
        const setVisibility = vi
            .spyOn(mounted.client, 'setRecipeVisibility')
            .mockResolvedValue(makeRecipeDetail({ id: 'rec_1', visibility: RecipeVisibility.PRIVATE }));

        act(() => makePublicItem(mounted)?.onSelect());
        act(() => mounted.result.current.dialogs.statement.dispatch({ type: 'choose', answer: 'paidSite' }));
        act(() =>
            mounted.result.current.dialogs.statement.dispatch({
                type: 'paidSite',
                text: ' Sam’s Subscription Kitchen ',
            }),
        );
        await act(async () => mounted.result.current.dialogs.statement.onConfirm());

        expect(setVisibility).toHaveBeenCalledTimes(1);
        expect(setVisibility).toHaveBeenCalledWith('rec_1', RecipeVisibility.PRIVATE, {
            statement: {
                kind: 'paid_site',
                citation: 'Sam’s Subscription Kitchen',
                wording: { version: 'statementPaidSite.v1', locale: 'en' },
            },
        });
        await waitFor(() => expect(mounted.result.current.dialogs.statement.open).toBe(false));
        expect(mounted.result.current.visibilityNotice).toBeUndefined();
    });

    it('a saved paid-site recipe no longer offers Make public', () => {
        const mounted = mount({
            ...owner,
            recipe: { ...PRIVATE, sourceType: RecipeSourceType.IMPORTED_PAID, sourceKind: 'paid_site' },
        });

        expect(makePublicItem(mounted)).toBeUndefined();
    });

    it('Cancel closes the sheet and sends nothing', () => {
        const mounted = mount({ ...owner, recipe: { ...PRIVATE, publicNeedsStatement: true } });
        const setVisibility = vi.spyOn(mounted.client, 'setRecipeVisibility');

        act(() => makePublicItem(mounted)?.onSelect());
        act(() => mounted.result.current.dialogs.statement.onDismiss());

        expect(mounted.result.current.dialogs.statement.open).toBe(false);
        expect(setVisibility).not.toHaveBeenCalled();
    });

    it('opens idle: with no write failed or refused, the sheet is not drawn as failed (qse #488 f5)', () => {
        const mounted = mount({ ...owner, recipe: { ...PRIVATE, publicNeedsStatement: true } });

        act(() => makePublicItem(mounted)?.onSelect());

        expect(mounted.result.current.dialogs.statement.open).toBe(true);
        expect(mounted.result.current.dialogs.statement.view).toMatchObject({ busy: false, errorText: undefined });
    });

    it('a failed answer says so inside the sheet, and Confirm retries', async () => {
        const mounted = mount({ ...owner, recipe: { ...PRIVATE, publicNeedsStatement: true } });
        vi.spyOn(mounted.client, 'setRecipeVisibility').mockRejectedValue(new Error('offline'));

        act(() => makePublicItem(mounted)?.onSelect());
        act(() => mounted.result.current.dialogs.statement.dispatch({ type: 'choose', answer: 'authored' }));
        await act(async () => mounted.result.current.dialogs.statement.onConfirm());

        await waitFor(() => {
            expect(mounted.result.current.dialogs.statement.view.errorText).toEqual(expect.any(String));
        });
    });

    it('offers NO Make public on a recipe the server holds out of Public, and says why', () => {
        const mounted = mount({ ...owner, recipe: { ...PRIVATE, publicNeedsCheck: true } });

        expect(makePublicItem(mounted)).toBeUndefined();
        expect(mounted.result.current.visibilityNotice).toEqual({
            kind: 'standing',
            reason: 'sourceConflict',
            text: 'This recipe stays private because it was saved with a source.',
        });
    });

    it('keeps Make public in the menu but unavailable while offline, saying why, and runs nothing', () => {
        const mounted = mount({ ...owner, recipe: PRIVATE, offline: true });

        expect(makePublicItem(mounted)?.unavailable).toBe('You’re offline. Try again when you’re back online.');
        expect(mounted.result.current.dialogs.makePublic.open).toBe(false);
    });

    describe('the source lock (ADR-0100)', () => {
        const CONFIRMED_OWN = { sourceConfirmed: true, statementKind: 'authored' as const };

        it('draws the own-answers sheet for a confirmed "I wrote this", and the ordinary one for an unconfirmed recipe', () => {
            const confirmed = mount({ ...owner, recipe: { ...PRIVATE, ...CONFIRMED_OWN } });
            const unconfirmed = mount({ ...owner, recipe: { ...PRIVATE, ...CONFIRMED_OWN, sourceConfirmed: false } });

            const idsOf = (mounted: typeof confirmed) =>
                mounted.result.current.dialogs.statement.view.options.map((option) => option.id);
            const bookHintOf = (mounted: typeof confirmed) =>
                mounted.result.current.dialogs.statement.view.options.find((option) => option.id === 'book')?.hint ??
                '';

            expect(idsOf(confirmed)).toEqual(['authored', 'book', 'paidSite']);
            expect(bookHintOf(confirmed)).toContain('Once you confirm, this answer is locked.');
            expect(idsOf(unconfirmed)).toEqual(['authored', 'publicWeb', 'paidSite', 'book', 'fromPerson']);
        });

        it('says a refused change inside the sheet as the locked copy, never as the generic failure, and reads the recipe again', async () => {
            const mounted = mount({ ...owner, recipe: { ...PRIVATE, ...CONFIRMED_OWN } });
            vi.spyOn(mounted.client, 'setRecipeVisibility').mockRejectedValue(new SourceLockedError('locked'));
            const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
            onTestFinished(() => {
                invalidate.mockRestore();
            });

            act(() => {
                makePublicItem(mounted)?.onSelect();
            });
            act(() => {
                mounted.result.current.dialogs.makePublic.onConfirm();
            });

            await waitFor(() => {
                expect(mounted.result.current.dialogs.statement.view.errorText).toBe(
                    'That source change wasn’t saved. Only Commise can change this source.',
                );
            });
            expect(mounted.result.current.dialogs.makePublic.error).toBe(false);
            expect(invalidate).toHaveBeenCalledWith({ queryKey: recipeServiceKeys.recipe('rec_1') });
        });

        it('a plain refusal that is not a source lock stays the generic failure, with no locked copy', async () => {
            const mounted = mount({ ...owner, recipe: { ...PRIVATE, ...CONFIRMED_OWN } });
            vi.spyOn(mounted.client, 'setRecipeVisibility').mockRejectedValue(new Error('offline'));

            act(() => {
                makePublicItem(mounted)?.onSelect();
            });
            act(() => {
                mounted.result.current.dialogs.makePublic.onConfirm();
            });

            await waitFor(() => {
                expect(mounted.result.current.dialogs.makePublic.error).toBe(true);
            });
            expect(mounted.result.current.dialogs.statement.view.errorText).toEqual(expect.any(String));
            expect(mounted.result.current.dialogs.statement.view.errorText).not.toBe(
                'That source change wasn’t saved. Only Commise can change this source.',
            );
        });
    });

    describe('the four reasons a 400 INVALID_VISIBILITY names', () => {
        async function refusedWith(reason: ConstructorParameters<typeof InvalidVisibilityError>[1]) {
            const mounted = mount({ ...owner, recipe: PRIVATE });
            vi.spyOn(mounted.client, 'setRecipeVisibility').mockRejectedValue(
                new InvalidVisibilityError('refused', reason),
            );
            const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');

            act(() => makePublicItem(mounted)?.onSelect());
            await act(async () => mounted.result.current.dialogs.makePublic.onConfirm());

            return { mounted, invalidate };
        }

        it('STATEMENT_REQUIRED opens the sheet and closes the confirm', async () => {
            const { mounted } = await refusedWith('STATEMENT_REQUIRED');

            await waitFor(() => expect(mounted.result.current.dialogs.statement.open).toBe(true));
            expect(mounted.result.current.dialogs.makePublic.open).toBe(false);
            expect(mounted.reportError).not.toHaveBeenCalled();
        });

        /** A Make public the server refuses with STATEMENT_REQUIRED; the NEXT write is `next`. */
        async function askedForStatement(next: () => Promise<RecipeDetail>) {
            const mounted = mount({ ...owner, recipe: PRIVATE });
            const write = vi
                .spyOn(mounted.client, 'setRecipeVisibility')
                .mockRejectedValueOnce(new InvalidVisibilityError('refused', 'STATEMENT_REQUIRED'))
                .mockImplementation(next);

            act(() => makePublicItem(mounted)?.onSelect());
            await act(async () => mounted.result.current.dialogs.makePublic.onConfirm());
            await waitFor(() => expect(mounted.result.current.dialogs.statement.open).toBe(true));

            return { mounted, write };
        }

        it('dismissing the refusal-opened sheet leaves the confirm closed', async () => {
            const { mounted } = await askedForStatement(() => new Promise(() => undefined));

            act(() => mounted.result.current.dialogs.statement.onDismiss());

            expect(mounted.result.current.dialogs.statement.open).toBe(false);
            expect(mounted.result.current.dialogs.makePublic.open).toBe(false);
        });

        it('answering the refusal-opened sheet keeps it open and busy, with the confirm closed, while the write is in flight', async () => {
            const { mounted, write } = await askedForStatement(() => new Promise(() => undefined));

            act(() => mounted.result.current.dialogs.statement.dispatch({ type: 'choose', answer: 'authored' }));
            await act(async () => mounted.result.current.dialogs.statement.onConfirm());

            await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
            expect(mounted.result.current.dialogs.statement.open).toBe(true);
            expect(mounted.result.current.dialogs.statement.view.busy).toBe(true);
            expect(mounted.result.current.dialogs.makePublic.open).toBe(false);
        });

        it('a successful answer closes both', async () => {
            const { mounted } = await askedForStatement(() =>
                Promise.resolve(makeRecipeDetail({ id: 'rec_1', visibility: RecipeVisibility.PUBLIC })),
            );

            act(() => mounted.result.current.dialogs.statement.dispatch({ type: 'choose', answer: 'authored' }));
            await act(async () => mounted.result.current.dialogs.statement.onConfirm());

            await waitFor(() => expect(mounted.result.current.dialogs.statement.open).toBe(false));
            expect(mounted.result.current.dialogs.makePublic.open).toBe(false);
        });

        it('SOURCE_CONFLICT closes the dialog, reads the recipe again, and says the recipe is held', async () => {
            const { mounted, invalidate } = await refusedWith('SOURCE_CONFLICT');

            await waitFor(() => expect(mounted.result.current.dialogs.makePublic.open).toBe(false));
            expect(invalidate).toHaveBeenCalledWith(
                expect.objectContaining({ queryKey: expect.arrayContaining(['rec_1']) }),
            );
            expect(mounted.result.current.visibilityNotice).toEqual({
                kind: 'standing',
                reason: 'sourceConflict',
                text: 'This recipe stays private because it was saved with a source.',
            });
        });

        it.each(['PUBLIC_CONFIRMATION_REQUIRED', 'FROM_PERSON_PRIVATE_ONLY'] as const)(
            '%s is a client bug: the generic failure is said, and it is reported',
            async (reason) => {
                const { mounted } = await refusedWith(reason);

                await waitFor(() => expect(mounted.reportError).toHaveBeenCalledTimes(1));
                expect(mounted.reportError).toHaveBeenCalledWith(
                    expect.objectContaining({ reason }),
                    expect.objectContaining({ operation: 'recipeVisibility' }),
                );
                expect(mounted.result.current.dialogs.makePublic.error).toBe(true);
            },
        );
    });
});

describe('useRecipeDetailController — Start cooking', () => {
    /** A recipe's steps: `count` plain steps, numbered from 1. */
    const stepsOf = (count: number): RecipeDetail['steps'] =>
        Array.from({ length: count }, (_, index) => ({ stepNumber: index + 1, instruction: `Do step ${index + 1}.` }));

    it.each([
        ['a published recipe with steps', RecipeStatus.PUBLISHED, 6, true],
        ['a published recipe with no steps', RecipeStatus.PUBLISHED, 0, false],
        ['a draft with steps', RecipeStatus.DRAFT, 6, false],
        ['a draft with no steps', RecipeStatus.DRAFT, 0, false],
    ])('%s -> offered: %s', (_label, status, count, expected) => {
        const { result } = mount({ recipe: { status, steps: stepsOf(count) } });

        expect(result.current.canStartCooking).toBe(expected);
    });

    // A step with no text is not a step for the cook (FR-033a).
    it.each([
        ['every step blank', ['', '   ', '\n'], false],
        ['a blank step among real ones', ['Heat the oil.', '', 'Fry.'], true],
        ['a blank step first, then a real one', ['', 'Heat the oil.'], true],
    ])('%s', (_label, instructions, expected) => {
        const steps = instructions.map((instruction, index) => ({ stepNumber: index + 1, instruction }));
        const { result } = mount({ recipe: { status: RecipeStatus.PUBLISHED, steps } });

        expect(result.current.canStartCooking).toBe(expected);
    });

    it('offers it to another cook for a public recipe, exactly as to its owner (the rule has no viewer)', () => {
        const owner = mount({ sessionClaims: { external_id: OWNER }, recipe: { steps: stepsOf(3) } });
        const other = mount({ sessionClaims: { external_id: 'usr_other' }, recipe: { steps: stepsOf(3) } });

        expect(owner.result.current.canStartCooking).toBe(true);
        expect(other.result.current.canStartCooking).toBe(true);
    });

    it('reads the same rule the core exports, so a change to it moves the gate', () => {
        // One authority: the gate is `isCookable` over the recipe's own status and step count.
        const recipe = { status: RecipeStatus.PUBLISHED, steps: stepsOf(2) };
        const { result } = mount({ recipe });

        expect(result.current.canStartCooking).toBe(isCookable({ status: recipe.status, stepCount: 2 }));
    });
});

/**
 * Board P6 (plan makePublicRefusalNotice U2, AE1-AE6): the page says why a private recipe stays private, as one standing
 * line for the owner, and offers Make public only when nothing stops it. The line is announced once, only when it first
 * appears after the cook's answer: a page that loads with it says nothing.
 */
describe('useRecipeDetailController — why a private recipe stays private (P6)', () => {
    const owner = { sessionClaims: { external_id: OWNER }, profile: settledProfile(OWNER, 'upsell') };
    const PRIVATE = { visibility: RecipeVisibility.PRIVATE };
    const OWES = { ...PRIVATE, publicNeedsStatement: true };
    const makePublicItem = (mounted: Mounted) =>
        mounted.result.current.menu?.items.find((item) => item.id === 'makePublic');
    const standingOf = (mounted: Mounted) =>
        mounted.result.current.visibilityNotice?.kind === 'standing'
            ? mounted.result.current.visibilityNotice
            : undefined;
    const WEB = { sourceType: RecipeSourceType.IMPORTED_PUBLIC, sourceKind: 'public_web' } as const;
    const BOOK = { sourceType: RecipeSourceType.IMPORTED_PHYSICAL, sourceKind: 'book' } as const;
    const PAID = { sourceType: RecipeSourceType.IMPORTED_PAID, sourceKind: 'paid_site' } as const;

    it.each([
        ['a web page', WEB, 'This recipe stays private because it’s from a web page.'],
        ['a book', BOOK, 'This recipe stays private because it’s from a cookbook or magazine.'],
        ['a paid website', PAID, 'This recipe stays private because it’s from a paid website.'],
        [
            'another person',
            { statementKind: 'fromPerson' },
            'This recipe stays private because it’s from another person.',
        ],
    ] as const)('AE1-AE3: a saved recipe from %s shows its line and offers no Make public', (_name, facts, line) => {
        const mounted = mount({ ...owner, recipe: { ...PRIVATE, ...facts } });

        expect(standingOf(mounted)?.text).toBe(line);
        expect(makePublicItem(mounted)).toBeUndefined();
    });

    it('AE3: a "From another person" recipe offers no Make public even though its rule is slots', () => {
        const mounted = mount({ ...owner, recipe: { ...PRIVATE, statementKind: 'fromPerson' } });

        expect(makePublicItem(mounted)).toBeUndefined();
    });

    it('R3: "From another person" wins over a held recipe', () => {
        const mounted = mount({
            ...owner,
            recipe: { ...PRIVATE, statementKind: 'fromPerson', publicNeedsCheck: true },
        });

        expect(standingOf(mounted)?.reason).toBe('fromPerson');
    });

    it('says the held line for a recipe a recorded source holds out of Public, and offers no Make public', () => {
        const mounted = mount({ ...owner, recipe: { ...PRIVATE, publicNeedsCheck: true } });

        expect(standingOf(mounted)?.reason).toBe('sourceConflict');
        expect(makePublicItem(mounted)).toBeUndefined();
    });

    it('AE4: a page that opens with the line announces nothing', () => {
        const mounted = mount({ ...owner, recipe: { ...PRIVATE, ...WEB } });

        expect(standingOf(mounted)).toBeDefined();
        expect(mounted.result.current.visibilityAnnouncement).toBeUndefined();
    });

    it('AE4: a page whose viewer is read later announces nothing either', () => {
        const mounted = mount({ profile: profileInFlight, recipe: { ...PRIVATE, ...WEB } });

        mounted.showRecipe({});
        expect(mounted.result.current.visibilityAnnouncement).toBeUndefined();
    });

    it.each([
        ['a web page', WEB, 'This recipe stays private because it’s from a web page.'],
        ['a book', BOOK, 'This recipe stays private because it’s from a cookbook or magazine.'],
        ['a paid website', PAID, 'This recipe stays private because it’s from a paid website.'],
        [
            'another person',
            { statementKind: 'fromPerson' },
            'This recipe stays private because it’s from another person.',
        ],
    ] as const)('AE1-AE3: after the answer %s, the line appears and is announced once', (_name, facts, line) => {
        const mounted = mount({ ...owner, recipe: OWES });

        expect(standingOf(mounted)).toBeUndefined();
        expect(mounted.result.current.visibilityAnnouncement).toBeUndefined();

        // The server's answer reaches the page through its query cache: the same recipe, now private with the answer.
        mounted.showRecipe({ ...PRIVATE, publicNeedsStatement: false, ...facts });

        expect(standingOf(mounted)?.text).toBe(line);
        expect(mounted.result.current.visibilityAnnouncement).toBe(line);
        expect(makePublicItem(mounted)).toBeUndefined();

        // Rendering again, with nothing changed, says nothing new.
        mounted.showRecipe({ ...PRIVATE, publicNeedsStatement: false, ...facts });
        expect(mounted.result.current.visibilityAnnouncement).toBe(line);
    });

    it('a change from one reason to another shows the new line and says nothing', () => {
        const mounted = mount({ ...owner, recipe: { ...PRIVATE, ...WEB } });

        mounted.showRecipe({ ...PRIVATE, ...PAID });

        expect(standingOf(mounted)?.reason).toBe('policy.paidSite');
        expect(mounted.result.current.visibilityAnnouncement).toBeUndefined();
    });

    it('AE5: "I wrote this" shows no line and keeps Make public', () => {
        const mounted = mount({ ...owner, recipe: { ...PRIVATE, statementKind: 'authored' } });

        expect(mounted.result.current.visibilityNotice).toBeUndefined();
        expect(makePublicItem(mounted)).toBeDefined();
    });

    it('AE6: a cook who does not own the recipe sees no line for any reason', () => {
        const other = { sessionClaims: { external_id: 'usr_other' }, profile: settledProfile('usr_other', 'upsell') };

        for (const facts of [WEB, BOOK, PAID, { statementKind: 'fromPerson' as const }, { publicNeedsCheck: true }]) {
            expect(
                mount({ ...other, recipe: { ...PRIVATE, ...facts } }).result.current.visibilityNotice,
            ).toBeUndefined();
        }
    });

    // ADR-0077: the cook and their household can open a private recipe. The reason is the owner's own record (the statement is
    // owner-only on the wire), so a household member, who is a signed-in cook that does not own it, never sees the line.
    it.each([
        ['a web page', WEB],
        ['a book', BOOK],
        ['a paid website', PAID],
        ['another person', { statementKind: 'fromPerson' as const }],
        ['a recorded source', { publicNeedsCheck: true }],
    ])('a household member reading a private recipe from %s sees no line and no announcement', (_name, facts) => {
        const member = mount({
            sessionClaims: { external_id: 'usr_household_member' },
            profile: settledProfile('usr_household_member', 'upsell'),
            recipe: { ...PRIVATE, ...facts },
        });

        expect(member.result.current.viewerIsOwner).toBe(false);
        expect(member.result.current.visibilityNotice).toBeUndefined();
        expect(member.result.current.visibilityAnnouncement).toBeUndefined();
    });

    it('the owner of a PUBLIC recipe whose facts give a reason sees no standing line', () => {
        const mounted = mount({ ...owner, recipe: { visibility: RecipeVisibility.PUBLIC, ...WEB } });

        expect(mounted.result.current.visibilityNotice).toBeUndefined();
    });

    it('KTD-7: a recipe with no statement and nothing recorded keeps Make public, even if a past attestation existed (not on the wire)', () => {
        const mounted = mount({ ...owner, recipe: PRIVATE });

        expect(makePublicItem(mounted)).toBeDefined();
        expect(mounted.result.current.visibilityNotice).toBeUndefined();
    });
});
