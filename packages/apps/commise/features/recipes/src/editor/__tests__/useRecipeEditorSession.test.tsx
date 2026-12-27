/**
 * {@link useRecipeEditorSession} — the editor session both containers mount (finding 12 of the 2026-10-09 review: about
 * 150 lines of it were copied into the web container and the native screen). It binds the editor's lifecycle to its
 * ports: the hand-offs to a NAVIGATION PORT each platform maps to its own router, the visibility follow-up, a leave the
 * platform hears by another route, and Paste a list, whose gate and whose hold on the create the editor decides.
 *
 * Real hooks over the type-checked fake client; the write port is the fake outbox the lifecycle suite uses.
 */
import { SnackbarHost } from '@commise/ui/snackbar';
import type { PrivateRefusal } from '../../actions/privateGate.js';
import { makeQuietFoodClient } from '@commise/test-utils';
import { FoodServiceProvider } from '@kitchensink/food-service-client/hooks';
import {
    extractSourceLink,
    RecipeSourceType,
    RecipeStatus,
    RecipeVisibility,
    type RecipeDetail,
} from '@kitchensink/recipe-core';
import { RecipeServiceProvider } from '@kitchensink/recipe-service-client/hooks';
import { createFakeRecipeServiceClient } from '@kitchensink/recipe-service-client/testing';
import {
    recipeQueries,
    recipeServiceKeys,
    type RecipeServiceClient,
    PrivateSlotsFullError,
} from '@kitchensink/recipe-service-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { makeFakeEditorWritePort } from '../../__fixtures__/editorWritePort.js';
import { makeRecipeDetail as makeBaseRecipeDetail } from '../../__fixtures__/index.js';

/**
 * A recipe as the editor meets one: with a cuisine, which Publish needs since 2026-10-13. The shared Object Mother states
 * none, and every Publish case here is about the editor's machinery, not the cuisine rule (`validate.test.ts` owns it).
 */
const makeRecipeDetail = (...[overrides]: Parameters<typeof makeBaseRecipeDetail>) =>
    makeBaseRecipeDetail({ cuisine: 'Italian', ...overrides });

import { toRecipeFormValues } from '../../form/wire.js';
import type { EditorSeed } from '../../hooks/useRecipeEditor.js';
import type { DraftStore } from '../draftStore.js';
import { useRecipeEditorSession, type EditorNavigation } from '../useRecipeEditorSession.js';

const NO_DRAFTS: DraftStore = {
    load: async () => undefined,
    save: async () => undefined,
    discard: async () => undefined,
    adopt: async () => undefined,
    clear: async () => undefined,
};

function navigation() {
    return {
        finished: vi.fn<EditorNavigation['finished']>(),
        leftForRecipe: vi.fn<EditorNavigation['leftForRecipe']>(),
        discarded: vi.fn<EditorNavigation['discarded']>(),
        subscribeToLeave: vi.fn<NonNullable<EditorNavigation['subscribeToLeave']>>(),
    };
}

function mount(
    seed: EditorSeed = {},
    client: RecipeServiceClient = createFakeRecipeServiceClient(),
    options: {
        readonly strict?: boolean;
        readonly drafts?: DraftStore;
        readonly onRecipeRef?: (ref: string) => void;
        /** Why the server is KNOWN to refuse a change to private (`useRecipePrivate`); undefined = nothing known. */
        readonly privateRefusal?: PrivateRefusal | undefined;
    } = {},
) {
    const port = makeFakeEditorWritePort();
    const nav = navigation();
    let leave: (() => void) | undefined;
    nav.subscribeToLeave.mockImplementation((listener: () => void) => {
        leave = listener;

        return () => undefined;
    });
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false } } });
    const providers = ({ children }: { readonly children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
            <RecipeServiceProvider client={client}>
                <FoodServiceProvider client={makeQuietFoodClient()} subject="user_cook">
                    <SnackbarHost>{children}</SnackbarHost>
                </FoodServiceProvider>
            </RecipeServiceProvider>
        </QueryClientProvider>
    );
    const view = renderHook(
        () =>
            useRecipeEditorSession({
                seed,
                locale: 'en',
                keep: 'disk',
                port,
                drafts: options.drafts ?? NO_DRAFTS,
                navigation: nav,
                reportError: vi.fn(),
                openPaste: false,
                privateRefusal: options.privateRefusal,
                ...(options.onRecipeRef === undefined ? {} : { onRecipeRef: options.onRecipeRef }),
            }),
        // ⚠️ `reactStrictMode`, not a `<StrictMode>` inside the wrapper: React replays effects only for a StrictMode the
        // ROOT renders, so a wrapper-level one ran no replay and the StrictMode tests here proved nothing.
        { wrapper: providers, reactStrictMode: options.strict === true },
    );

    return { ...view, port, nav, client, queryClient, leave: () => leave?.() };
}

/** Let promise callbacks and effects run. */
async function settle(): Promise<void> {
    for (let turn = 0; turn < 3; turn += 1) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
    }
}

const complete = (over: Partial<RecipeDetail> = {}) =>
    makeRecipeDetail({ id: 'rec_9', currentVersion: 1, status: RecipeStatus.DRAFT, ...over });

describe('useRecipeEditorSession — the hand-offs, through the navigation port', () => {
    it('a first publish shows the recipe, after making it private when the answer is public', async () => {
        const client = createFakeRecipeServiceClient();
        const setVisibility = vi.spyOn(client, 'setRecipeVisibility');
        const { result, port, nav } = mount({}, client);

        act(() => {
            result.current.editor.setValues({
                ...toRecipeFormValues(complete()),
                visibility: RecipeVisibility.PRIVATE,
            });
        });
        act(() => {
            result.current.editor.publish('');
        });
        await settle();
        act(() => {
            port.sync(
                port.lastSeq(),
                complete({ status: RecipeStatus.PUBLISHED, visibility: RecipeVisibility.PUBLIC }),
            );
        });
        await settle();

        // E8: the hand-off names how the editor finished, for the snackbar the next page shows.
        expect(nav.finished).toHaveBeenCalledWith('rec_9', {
            outcome: 'firstPublish',
            privateRefused: undefined,
            staysPrivate: false,
        });
        await waitFor(() => expect(setVisibility).toHaveBeenCalledWith('rec_9', RecipeVisibility.PRIVATE, undefined));
    });

    it('⛔ a first publish the server answers private finishes as staying private', async () => {
        const { result, port, nav } = mount({});

        act(() => {
            result.current.editor.setValues({
                ...toRecipeFormValues(complete()),
                visibility: RecipeVisibility.PRIVATE,
            });
        });
        act(() => {
            result.current.editor.publish('');
        });
        await settle();
        act(() => {
            port.sync(
                port.lastSeq(),
                complete({ status: RecipeStatus.PUBLISHED, visibility: RecipeVisibility.PRIVATE }),
            );
        });
        await settle();

        expect(nav.finished).toHaveBeenCalledExactlyOnceWith('rec_9', {
            outcome: 'firstPublish',
            privateRefused: undefined,
            staysPrivate: true,
        });
    });

    /**
     * ADDED for the owner rule "nothing may turn a private recipe public on its own": a stored draft the server holds as
     * Public, marked Private, has the visibility written through the real mutation BEFORE the publish update is queued.
     */
    it('⛔ a stored public draft marked Private has its visibility written before the publish is queued', async () => {
        const client = createFakeRecipeServiceClient();
        const stored = complete({ visibility: RecipeVisibility.PUBLIC });
        const setVisibility = vi
            .spyOn(client, 'setRecipeVisibility')
            .mockResolvedValue({ ...stored, visibility: RecipeVisibility.PRIVATE });
        const { result, port } = mount({ recipe: stored }, client);

        act(() => {
            result.current.editor.setField('visibility', RecipeVisibility.PRIVATE);
        });
        act(() => {
            result.current.editor.publish('');
        });

        expect(port.submitted).toHaveLength(0);
        await waitFor(() => expect(setVisibility).toHaveBeenCalledWith('rec_9', RecipeVisibility.PRIVATE, undefined));
        await waitFor(() => expect(port.submitted).toHaveLength(1));
        expect(port.submitted[0]).toMatchObject({ intentKind: 'update', payload: { input: { status: 'published' } } });
    });

    it('Save changes on a published recipe finishes as changesSaved', async () => {
        const stored = complete({ status: RecipeStatus.PUBLISHED });
        const { result, port, nav } = mount({ recipe: stored });

        act(() => {
            result.current.editor.setField('description', 'Creamier.');
        });
        act(() => {
            result.current.editor.saveChanges('');
        });
        await settle();
        act(() => {
            port.sync(port.lastSeq(), { ...stored, currentVersion: 2 });
        });
        await settle();

        expect(nav.finished).toHaveBeenCalledExactlyOnceWith('rec_9', {
            outcome: 'changesSaved',
            privateRefused: undefined,
            staysPrivate: true,
        });
    });

    /**
     * The stuck-save defect, at the hand-off: the editor opened on a private recipe that was made public elsewhere (a
     * stale seed), so its draft still says Private when the save's answer says public. For a cook the server refuses
     * Private, nothing is sent — it would be refused after the editor had gone — and the finish says why.
     */
    it.each([
        ['final', 'final'],
        ['premium', 'premium'],
        ['every private slot used', 'slots'],
    ] as const)('⛔ with %s known, a refused Private is not sent, and the finish says so', async (_why, refusal) => {
        const client = createFakeRecipeServiceClient();
        const setVisibility = vi.spyOn(client, 'setRecipeVisibility');
        const stored = complete({ status: RecipeStatus.PUBLISHED, visibility: RecipeVisibility.PRIVATE });
        const { result, port, nav } = mount({ recipe: stored }, client, { privateRefusal: refusal });

        act(() => {
            result.current.editor.setField('description', 'Creamier.');
        });
        act(() => {
            result.current.editor.saveChanges('');
        });
        await settle();
        act(() => {
            port.sync(port.lastSeq(), { ...stored, currentVersion: 2, visibility: RecipeVisibility.PUBLIC });
        });
        await settle();

        expect(nav.finished).toHaveBeenCalledExactlyOnceWith('rec_9', {
            outcome: 'changesSaved',
            privateRefused: refusal,
            staysPrivate: false,
        });
        expect(setVisibility).not.toHaveBeenCalled();
    });

    // Review B1: a profile read still pending OR failed is UNKNOWN, never a refusal — the display's `hidden` for a failed
    // read must not decide a write, or an entitled cook's Private is withheld and the recipe published. ADR-0073 adds the
    // slot count: a standing still loading or failed is unknown too, and the server decides under its lock.
    it('⛔ while no refusal is KNOWN (paid features or slot count loading or failed), the Private is sent and the server decides', async () => {
        const client = createFakeRecipeServiceClient();
        const setVisibility = vi.spyOn(client, 'setRecipeVisibility');
        const stored = complete({ status: RecipeStatus.PUBLISHED, visibility: RecipeVisibility.PRIVATE });
        const { result, port, nav } = mount({ recipe: stored }, client, { privateRefusal: undefined });

        act(() => {
            result.current.editor.setField('description', 'Creamier.');
        });
        act(() => {
            result.current.editor.saveChanges('');
        });
        await settle();
        act(() => {
            port.sync(port.lastSeq(), { ...stored, currentVersion: 2, visibility: RecipeVisibility.PUBLIC });
        });
        await settle();

        expect(nav.finished).toHaveBeenCalledExactlyOnceWith('rec_9', {
            outcome: 'changesSaved',
            privateRefused: undefined,
            staysPrivate: false,
        });
        await waitFor(() => expect(setVisibility).toHaveBeenCalledWith('rec_9', RecipeVisibility.PRIVATE, undefined));
    });

    it('⛔ a new recipe`s create never carries a Private the server refuses: it goes out public', async () => {
        const { result, port } = mount({}, createFakeRecipeServiceClient(), { privateRefusal: 'final' });

        act(() => {
            result.current.editor.setValues({
                ...toRecipeFormValues(complete()),
                visibility: RecipeVisibility.PRIVATE,
            });
        });
        act(() => {
            result.current.editor.publish('');
        });
        await settle();

        expect(port.submitted.at(-1)?.payload).toMatchObject({ input: { visibility: RecipeVisibility.PUBLIC } });
    });

    // Preview may be opened while a finishing write waits for the connection; its answer moves the cook on.
    it('⛔ Preview opened while a save is out closes when the save is answered, and says when it has gone', async () => {
        const stored = complete({ status: RecipeStatus.PUBLISHED });
        const { result, port } = mount({ recipe: stored });

        act(() => {
            result.current.editor.setField('description', 'Creamier.');
        });
        act(() => {
            result.current.editor.saveChanges('');
        });
        await settle();
        act(() => {
            result.current.preview.show();
        });

        expect(result.current.preview).toMatchObject({ open: true, gone: false });

        act(() => {
            port.sync(port.lastSeq(), { ...stored, currentVersion: 2 });
        });
        await settle();

        expect(result.current.preview).toMatchObject({ open: false, gone: false });

        act(() => {
            result.current.preview.dismissed();
        });

        expect(result.current.preview).toMatchObject({ open: false, gone: true });
    });

    // REWRITTEN rule (review of the #301 follow-up): Preview closes on what the answer DID, never on a status that also
    // moves between two steps of one Publish.
    it('⛔ a draft save landing leaves Preview open while the Publish behind it is still out', async () => {
        const stored = complete();
        const { result, port } = mount({ recipe: stored });

        act(() => {
            result.current.editor.setField('description', 'Creamier.');
        });
        act(() => {
            result.current.editor.checkpoint('sectionChange');
        });
        await settle();
        act(() => {
            port.claim(port.lastSeq());
        });
        act(() => {
            result.current.editor.setField('description', 'Creamier still.');
        });
        act(() => {
            result.current.editor.publish('');
        });
        await settle();
        act(() => {
            result.current.preview.show();
        });
        act(() => {
            port.sync(port.lastSeq(), { ...stored, description: 'Creamier.', currentVersion: 2 });
        });
        await settle();

        expect(port.submitted).toHaveLength(2);
        expect(result.current.editor.state.status).toBe('finishing');
        expect(result.current.preview.open).toBe(true);
    });

    it('⛔ a Private refused before the first Publish closes Preview, so its question can show', async () => {
        const client = createFakeRecipeServiceClient();
        let refuse: (error: Error) => void = () => undefined;
        vi.spyOn(client, 'setRecipeVisibility').mockReturnValue(
            new Promise((_resolve, reject) => {
                refuse = reject;
            }),
        );
        const { result } = mount({ recipe: complete({ visibility: RecipeVisibility.PUBLIC }) }, client);

        act(() => {
            result.current.editor.setValues({ ...result.current.editor.values, visibility: RecipeVisibility.PRIVATE });
        });
        act(() => {
            result.current.editor.publish('');
        });
        await settle();
        act(() => {
            result.current.preview.show();
        });
        await act(async () => {
            refuse(new PrivateSlotsFullError(50, 50));
        });
        await settle();

        expect(result.current.editor.publishBlocked).toMatchObject({ kind: 'noSlot' });
        expect(result.current.preview.open).toBe(false);
    });

    it('⛔ a save that parks closes Preview, and Preview can be opened again over the parked save', async () => {
        const { result, port } = mount({ recipe: complete({ status: RecipeStatus.PUBLISHED }) });

        act(() => {
            result.current.editor.setField('description', 'Creamier.');
        });
        act(() => {
            result.current.editor.saveChanges('');
        });
        await settle();
        act(() => {
            result.current.preview.show();
        });
        act(() => {
            port.park(port.lastSeq());
        });
        await settle();

        expect(result.current.editor.parked).toBeDefined();
        expect(result.current.preview.open).toBe(false);

        act(() => {
            result.current.preview.show();
        });

        expect(result.current.preview.open).toBe(true);
    });

    it('⛔ a late report of an earlier close does not say an open Preview has gone', () => {
        const { result } = mount({});

        act(() => {
            result.current.preview.show();
        });
        act(() => {
            result.current.preview.hide();
        });
        act(() => {
            result.current.preview.show();
        });
        act(() => {
            result.current.preview.dismissed();
        });

        expect(result.current.preview).toMatchObject({ open: true, gone: false });
    });

    // Review S1: the preview shows what will be sent, as the field does - one answer (`effectiveVisibility`).
    // REWRITTEN for the owner ruling of 2026-10-26 (ADR-0073 section 12): a draft holds no slot, so the slots refusal no
    // longer turns a DRAFT's Private into Public; `final` and `premium` still do, and a PUBLISHED recipe still meets `slots`.
    it('⛔ the preview shows a draft Private as Public only under a refusal that applies to drafts', () => {
        const values = { ...toRecipeFormValues(complete()), visibility: RecipeVisibility.PRIVATE, photos: [] };
        const final = mount({}, createFakeRecipeServiceClient(), { privateRefusal: 'final' });
        const slots = mount({}, createFakeRecipeServiceClient(), { privateRefusal: 'slots' });
        const granted = mount({}, createFakeRecipeServiceClient(), { privateRefusal: undefined });

        act(() => {
            final.result.current.editor.setValues(values);
            slots.result.current.editor.setValues(values);
            granted.result.current.editor.setValues(values);
        });

        expect(final.result.current.preview.recipe.visibility).toBe(RecipeVisibility.PUBLIC);
        expect(slots.result.current.preview.recipe.visibility).toBe(RecipeVisibility.PRIVATE);
        expect(granted.result.current.preview.recipe.visibility).toBe(RecipeVisibility.PRIVATE);
    });

    it('a PUBLISHED recipe asked for Private with every slot used previews as Public (a published move needs the slot)', () => {
        const published = complete({ status: RecipeStatus.PUBLISHED, visibility: RecipeVisibility.PUBLIC });
        const view = mount({ recipe: published }, createFakeRecipeServiceClient(), { privateRefusal: 'slots' });

        act(() => {
            view.result.current.editor.setValues({
                ...toRecipeFormValues(published),
                visibility: RecipeVisibility.PRIVATE,
            });
        });

        expect(view.result.current.preview.recipe.visibility).toBe(RecipeVisibility.PUBLIC);
    });

    // ADDED after review (ADR-0073 section 12). A Publish the client could not see coming (the slot read had failed or was
    // stale) parks when the server refuses the update for want of a slot. Try again asks the gate with the standing as it is
    // then, so the standing is re-read the moment the Publish parks - not whenever the tab next happens to refocus.
    it('⛔ re-reads the private-slot standing when a Publish parks, so Try again judges it afresh', async () => {
        const { result, port, queryClient } = mount({}, createFakeRecipeServiceClient(), { privateRefusal: undefined });
        const key = recipeServiceKeys.recipePrivateSlots;
        queryClient.setQueryData(key, { kind: 'limited', used: 3, limit: 50 });

        act(() => {
            result.current.editor.setValues({
                ...toRecipeFormValues(complete()),
                visibility: RecipeVisibility.PRIVATE,
            });
        });
        act(() => {
            result.current.editor.publish('');
        });
        await settle();
        expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);

        act(() => {
            port.park(port.lastSeq());
        });
        await settle();

        expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    });

    it('a discarded never-published recipe goes to My recipes; a published one`s discarded changes, to the recipe', async () => {
        const fresh = mount();

        act(() => {
            fresh.result.current.editor.discard();
        });
        expect(fresh.nav.discarded).toHaveBeenCalledTimes(1);

        const stored = mount({ recipe: complete({ status: RecipeStatus.PUBLISHED }) });

        act(() => {
            stored.result.current.editor.discard();
        });
        expect(stored.nav.leftForRecipe).toHaveBeenCalledWith('rec_9');
    });

    /**
     * ⛔ THE COOK SEES WHICH OUTCOME HAPPENED. A published recipe's parked save may have landed, and the recipe page would
     * otherwise show the copy cached for up to its 30 s `staleTime`. Leaving for the recipe marks its read stale, so the
     * page asks the server (the designer's ask for the published Discard).
     */
    it('⛔ leaving for the recipe marks its cached read stale, so the page shows the server`s copy', async () => {
        const stored = complete({ status: RecipeStatus.PUBLISHED });
        const client = createFakeRecipeServiceClient();
        const view = mount({ recipe: stored }, client);
        const key = recipeQueries(client).detail('rec_9').queryKey;

        view.queryClient.setQueryData(key, stored);
        expect(view.queryClient.getQueryState(key)?.isInvalidated).toBe(false);

        act(() => {
            view.result.current.editor.discard();
        });

        expect(view.nav.leftForRecipe).toHaveBeenCalledWith('rec_9');
        expect(view.queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    });

    it('a leave heard by another route than × runs the exit checkpoint: a titled new recipe is created', async () => {
        const { result, port, leave } = mount();

        act(() => {
            result.current.editor.setField('title', 'Soup');
        });
        act(() => {
            leave();
        });
        await settle();

        expect(port.submitted.map((intent) => intent.intentKind)).toEqual(['create']);
    });

    /**
     * ⛔ THE WEB HAS NO `beforeRemove` (staff-architect, 2026-10-09 review, Blocking). Browser Back or a shell link
     * unmounts the editor with no checkpoint, so a titled new recipe was never created and its draft was stranded under
     * a local ref the URL no longer named. Leaving by unmounting is a leave like any other.
     */
    it('⛔ an unmount is a leave: a titled new recipe is created', async () => {
        const { result, port, unmount } = mount();

        act(() => {
            result.current.editor.setField('title', 'Soup');
        });
        unmount();
        await settle();

        expect(port.submitted.map((intent) => intent.intentKind)).toEqual(['create']);
    });

    /**
     * ⛔ A LEAVE THE ROUTE GUARD HOLDS IS NOT A LEAVE YET (PR #180 follow-up). On native, Back and the edge swipe reach
     * `beforeRemove` before `PreventLeave` asks about a photo not uploaded yet. If the cook answers Stay, nothing may have
     * run the exit checkpoint: it marks the editor as leaving and releases a waiting paste early. The unmount runs the exit
     * for a leave that does go ahead.
     */
    it('⛔ a leave heard while a photo is at risk writes nothing; the unmount that follows a real leave does', async () => {
        vi.stubGlobal('fetch', () => new Promise<never>(() => undefined));
        const { result, port, leave, unmount } = mount({ recipe: complete() });

        act(() => {
            result.current.photos.manager.enqueuePicked(
                [
                    {
                        blob: new Blob(['x'], { type: 'image/png' }),
                        fileName: 'a.png',
                        contentType: 'image/png',
                        fileSize: 1,
                    },
                ],
                'add',
            );
        });
        // A change after the pick: the exit checkpoint would write it, so a write is how a premature exit shows.
        act(() => {
            result.current.editor.setField('description', 'Creamier.');
        });
        expect(result.current.photos.atRisk).toBe(true);

        act(() => {
            leave();
        });
        await settle();
        expect(port.submitted).toHaveLength(0);

        unmount();
        await settle();
        expect(port.submitted.map((intent) => intent.intentKind)).toEqual(['update']);
        vi.unstubAllGlobals();
    });

    /** Native hears `beforeRemove`, then unmounts: the second exit meets the first one's write on the wire and does nothing. */
    it('a leave and then the unmount send one write, not two', async () => {
        const { result, port, leave, unmount } = mount();

        act(() => {
            result.current.editor.setField('title', 'Soup');
        });
        act(() => {
            leave();
        });
        await settle();
        port.claim(port.lastSeq());
        unmount();
        await settle();

        expect(port.submitted).toHaveLength(1);
    });

    it('an unmount after the hand-off writes nothing: Discard closed the editor', async () => {
        const { result, port, unmount } = mount();

        act(() => {
            result.current.editor.setField('title', 'Soup');
        });
        act(() => {
            result.current.editor.discard();
        });
        unmount();
        await settle();

        expect(port.submitted).toEqual([]);
    });

    /**
     * React's StrictMode replays every effect once at mount in development, so the unmount's checkpoint runs there too.
     * It must be harmless: an untouched new editor writes nothing to the device or the server.
     */
    it('a StrictMode replay at mount writes nothing for an untouched new editor', async () => {
        const save = vi.fn(async () => undefined);
        const { port } = mount({}, createFakeRecipeServiceClient(), { strict: true, drafts: { ...NO_DRAFTS, save } });
        await settle();

        expect(port.submitted).toEqual([]);
        expect(save).not.toHaveBeenCalled();
    });
});

/**
 * E3 at the session: the exit checkpoint stops the address following the recipe. StrictMode's development replay runs
 * the unmount cleanup at mount, so the leave must be taken back when the effects run again, or the URL would never
 * follow a new recipe in development.
 */
describe('useRecipeEditorSession — the address after a leave (E3)', () => {
    it('stops following the created recipe once the leave began', async () => {
        const onRecipeRef = vi.fn<(ref: string) => void>();
        const { result, port, leave } = mount({}, createFakeRecipeServiceClient(), { onRecipeRef });

        act(() => {
            result.current.editor.setField('title', 'Soup');
        });
        act(() => {
            leave();
        });
        await settle();
        port.claim(port.lastSeq());
        onRecipeRef.mockClear();
        act(() => {
            port.sync(port.lastSeq(), complete());
        });
        await settle();

        expect(onRecipeRef).not.toHaveBeenCalled();
    });

    it('⛔ under the StrictMode replay the address still follows the created recipe', async () => {
        const onRecipeRef = vi.fn<(ref: string) => void>();
        const { result, port } = mount({}, createFakeRecipeServiceClient(), { strict: true, onRecipeRef });

        act(() => {
            result.current.editor.setField('title', 'Soup');
        });
        act(() => {
            result.current.editor.checkpoint('sectionChange');
        });
        await settle();
        act(() => {
            port.sync(port.lastSeq(), complete());
        });
        await settle();

        expect(onRecipeRef).toHaveBeenLastCalledWith('rec_9');
    });
});

describe('useRecipeEditorSession — Paste a list (owner D10 as amended 2026-10-09)', () => {
    it('is offered on a stored draft never published, and not on a published recipe', () => {
        // The stored draft has lines, so its heading offers it.
        expect(mount({ recipe: complete() }).result.current.paste.inHeading).toBe(true);
        expect(mount({ recipe: complete({ status: RecipeStatus.PUBLISHED }) }).result.current.paste.inHeading).toBe(
            false,
        );
        expect(mount({ recipe: complete({ status: RecipeStatus.PUBLISHED }) }).result.current.paste.view.onOpen).toBe(
            undefined,
        );
    });

    it('⛔ holds the create while a paste is on its way, so no pasted line joins a draft whose create went out', async () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'createParseJob').mockReturnValue(new Promise(() => undefined));
        const { result, port } = mount({}, client);

        act(() => {
            result.current.editor.setField('title', 'Soup');
        });
        act(() => {
            result.current.paste.sheet.setOpen(true);
        });
        act(() => {
            result.current.paste.sheet.setText('2 cups flour');
        });
        act(() => {
            result.current.paste.sheet.add();
        });
        await settle();
        expect(result.current.paste.pending).toBe(true);

        act(() => {
            result.current.editor.checkpoint('sectionChange');
        });
        await settle();

        expect(port.submitExclusive).not.toHaveBeenCalled();
    });
});

/**
 * ADDED for ADR-0089: a pasted web link becomes the recipe's Source. The session owns the Source's state and its
 * announcements; the pure decisions are `sourceLink.ts`'s, so these cases prove the wiring: what a paste does to the draft,
 * what the cook is told, and that the Private rule and the preview follow the DRAFT.
 */
describe('useRecipeEditorSession: the Source (ADR-0089)', () => {
    const ALLRECIPES = 'https://www.allrecipes.com/recipe/1/soup/';
    const BBC = 'https://www.bbcgoodfood.com/recipes/soup';

    const paste = (view: ReturnType<typeof mount>, text: string) => {
        act(() => {
            view.result.current.source.applyPasted(extractSourceLink(text), 'steps');
        });
    };

    it('a pasted link fills an empty Source, says so, and makes the recipe private only', () => {
        const view = mount();

        paste(view, `2 eggs\n${ALLRECIPES}`);

        expect(view.result.current.editor.values.sourceLink).toBe(ALLRECIPES);
        expect(view.result.current.source.row).toEqual({
            kind: 'filled',
            text: ALLRECIPES,
            site: 'allrecipes.com',
            fromPaste: true,
        });
        expect(view.result.current.source.notice).toMatchObject({
            text: 'Source set to allrecipes.com. This recipe will be private.',
        });
        expect(view.result.current.source.privateRule).toBe('privateOnly');
    });

    it('keeps a Source the cook already has, and says the other link was left out', () => {
        const view = mount();

        paste(view, BBC);
        paste(view, ALLRECIPES);

        expect(view.result.current.editor.values.sourceLink).toBe(BBC);
        expect(view.result.current.source.notice?.text).toBe(
            'Kept bbcgoodfood.com as the source. The other link was left out.',
        );
    });

    it('leaves a Commise link out with a note, and sets nothing', () => {
        const view = mount();

        paste(view, 'https://commise.app/en-US/recipes/1');

        expect(view.result.current.editor.values).not.toHaveProperty('sourceLink');
        expect(view.result.current.source.notice?.text).toBe('Left out a Commise link. It isn’t a source.');
    });

    it('each announcement is a new occurrence, so a repeated one is spoken again', () => {
        const view = mount();

        paste(view, 'https://commise.app/en-US/recipes/1');
        const first = view.result.current.source.notice?.n;
        paste(view, 'https://commise.app/en-US/recipes/2');

        expect(view.result.current.source.notice?.n).toBe((first ?? 0) + 1);
    });

    it('Remove empties the field, gives the cook’s choice and the slots rule back, and a pasted link the cook removed stays out', () => {
        const view = mount();

        paste(view, ALLRECIPES);
        act(() => {
            view.result.current.source.remove();
        });

        expect(view.result.current.editor.values).not.toHaveProperty('sourceLink');
        expect(view.result.current.source.row).toEqual({ kind: 'empty', text: '' });
        expect(view.result.current.source.privateRule).toBe('slots');
        // REWRITTEN for the designer's approval fixes: the emptied field is NOT asked for focus (that raised the keyboard over the
        // note). "Who can see it" is: the signal advances once, and nothing else in the Source asks for focus.
        expect(view.result.current.source.visibilityFocus).toBe(1);
        expect(view.result.current.source.pasteFocus).toBeUndefined();

        paste(view, ALLRECIPES);

        expect(view.result.current.editor.values).not.toHaveProperty('sourceLink');
    });

    it('typing in the field sets the text and drops the "added from your paste" caption', () => {
        const view = mount();

        paste(view, ALLRECIPES);
        act(() => {
            view.result.current.source.onChange(`${ALLRECIPES}2`);
        });

        expect(view.result.current.source.row).toMatchObject({ kind: 'filled', fromPaste: false });
    });

    // Rewritten by the 2026-11-15 owner ruling: it said a published recipe locks the Source. The first publish locks nothing;
    // a source a clone inherited does, so this proves the lock on that, published or not.
    it('a published clone keeps the source it inherited: the row is read only and a pasted link changes nothing', () => {
        const view = mount({
            recipe: complete({
                status: RecipeStatus.PUBLISHED,
                firstPublishedAt: '2026-11-01T00:00:00.000Z',
                clonedFromId: '00000000-0000-4000-8000-0000000000c1',
                sourceType: RecipeSourceType.IMPORTED_PUBLIC,
                sourceKind: 'public_web',
                sourceUrl: ALLRECIPES,
                visibility: RecipeVisibility.PRIVATE,
            }),
        });

        expect(view.result.current.source.row).toEqual({ kind: 'locked', site: 'allrecipes.com', url: ALLRECIPES });

        paste(view, BBC);

        expect(view.result.current.editor.values.sourceLink).toBe(ALLRECIPES);
        expect(view.result.current.source.notice?.text).toBe(
            'Left out the link. This recipe’s source can’t be added or changed.',
        );
    });

    it('a published recipe keeps its Source editable: a pasted link fills it', () => {
        const view = mount({
            recipe: complete({
                status: RecipeStatus.PUBLISHED,
                firstPublishedAt: '2026-11-01T00:00:00.000Z',
                visibility: RecipeVisibility.PRIVATE,
            }),
        });

        paste(view, BBC);

        expect(view.result.current.editor.values.sourceLink).toBe(BBC);
        expect(view.result.current.source.row).toMatchObject({ kind: 'filled' });
    });

    it('the inline Remove takes the source off WITHOUT moving focus to "Who can see it": the paste control gets it back', () => {
        const view = mount();

        act(() => {
            view.result.current.source.applyPasted(extractSourceLink(ALLRECIPES), 'ingredients');
        });
        expect(view.result.current.source.notice).toMatchObject({ kind: 'set', origin: 'ingredients' });

        act(() => {
            view.result.current.source.remove('notice');
        });

        expect(view.result.current.editor.values).not.toHaveProperty('sourceLink');
        expect(view.result.current.source.visibilityFocus).toBe(0);
        expect(view.result.current.source.pasteFocus).toBe('ingredients');
        expect(view.result.current.source.notice).toBeUndefined();

        act(() => {
            view.result.current.source.onPasteFocusHandled();
        });
        expect(view.result.current.source.pasteFocus).toBeUndefined();
    });

    it('the row’s own Remove asks "Who can see it" for focus, once per Remove, and not a paste control', () => {
        const view = mount();

        paste(view, ALLRECIPES);
        act(() => {
            view.result.current.source.remove();
        });

        expect(view.result.current.source.visibilityFocus).toBe(1);
        expect(view.result.current.source.pasteFocus).toBeUndefined();

        paste(view, BBC);
        act(() => {
            view.result.current.source.remove();
        });

        expect(view.result.current.source.visibilityFocus).toBe(2);
    });

    it('an address that is not a link yet is plain text while the cook types, and the error once they leave the field', () => {
        const view = mount();

        act(() => {
            view.result.current.source.onChange('https://exa');
        });
        expect(view.result.current.source.row).toEqual({ kind: 'empty', text: 'https://exa' });

        act(() => {
            view.result.current.source.onTouched();
        });
        expect(view.result.current.source.row).toEqual({ kind: 'invalid', text: 'https://exa' });

        act(() => {
            view.result.current.source.onChange('https://exam');
        });
        expect(view.result.current.source.row).toEqual({ kind: 'empty', text: 'https://exam' });
    });

    it('a refused Publish shows the error at once', () => {
        const view = mount();

        act(() => {
            view.result.current.source.onChange('soup');
        });
        act(() => {
            view.result.current.editor.publish('');
        });

        expect(view.result.current.source.row).toEqual({ kind: 'invalid', text: 'soup' });
    });

    it('the preview shows a draft with a web link as Private, whatever the cook chose', () => {
        const view = mount();

        act(() => {
            view.result.current.editor.setField('visibility', RecipeVisibility.PUBLIC);
        });
        paste(view, ALLRECIPES);

        expect(view.result.current.editor.values.visibility).toBe(RecipeVisibility.PUBLIC);
        expect(view.result.current.preview.recipe.visibility).toBe(RecipeVisibility.PRIVATE);
    });

    it('Paste a list: the link line is not counted or sent as an ingredient, and it fills the Source', async () => {
        const client = createFakeRecipeServiceClient();
        const createParseJob = vi.spyOn(client, 'createParseJob').mockReturnValue(new Promise(() => undefined));
        const view = mount({}, client);

        act(() => {
            view.result.current.paste.sheet.setOpen(true);
        });
        act(() => {
            view.result.current.paste.sheet.setText(`2 eggs\n1 cup flour\nSource: ${ALLRECIPES}`);
        });

        expect(view.result.current.paste.sheet.model.lineCount).toBe(2);

        act(() => {
            view.result.current.paste.sheet.add();
        });
        await settle();

        expect(createParseJob.mock.calls[0]?.[0]).toEqual({ text: '2 eggs\n1 cup flour' });
        expect(view.result.current.editor.values.sourceLink).toBe(ALLRECIPES);
    });
});

/**
 * ADR-0095: a paste that joins the draft marks it, so Publish asks where the recipe is from. Typing marks nothing.
 */
describe('useRecipeEditorSession — what marks a draft as pasted (ADR-0095)', () => {
    it('pasted steps mark the draft', () => {
        const view = mount();

        act(() => {
            view.result.current.appendSteps(['Boil the water.']);
        });

        expect(view.result.current.editor.values.pasted).toBe(true);
    });

    it('typing a title marks nothing', () => {
        const view = mount();

        act(() => {
            view.result.current.editor.setField('title', 'Soup');
        });

        expect(view.result.current.editor.values.pasted).toBeUndefined();
    });
});

/**
 * ADR-0095: taking off a source the server records is said once, in the snackbar's polite live region. A source the draft
 * only holds, or one the server records without a link to empty, is not.
 */
describe('useRecipeEditorSession — "Source removed." (ADR-0095)', () => {
    const recorded = () =>
        makeRecipeDetail({
            id: 'rec_9',
            status: RecipeStatus.DRAFT,
            sourceType: RecipeSourceType.IMPORTED_PUBLIC,
            sourceKind: 'public_web',
            sourceUrl: 'https://www.example.com/pie',
        });

    it('Remove says it once', () => {
        const view = mount({ recipe: recorded() });

        act(() => {
            view.result.current.source.remove();
        });

        expect(screen.getAllByText('Source removed.')).toHaveLength(1);
    });

    it('emptying the field and leaving it says it once, and leaving it again says nothing more', () => {
        const view = mount({ recipe: recorded() });

        act(() => {
            view.result.current.source.onChange('');
        });
        act(() => {
            view.result.current.source.onTouched();
        });
        act(() => {
            view.result.current.source.onTouched();
        });

        expect(screen.getAllByText('Source removed.')).toHaveLength(1);
    });

    it('says nothing for a recipe with no recorded source', () => {
        const view = mount({ recipe: complete() });

        act(() => {
            view.result.current.source.onChange('');
        });
        act(() => {
            view.result.current.source.onTouched();
        });

        expect(screen.queryByText('Source removed.')).toBeNull();
    });
});
