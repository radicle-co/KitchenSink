// @vitest-environment jsdom
/**
 * Component/characterization tests for `RecipePhotoUploaderContainer` (B14 — CP-9 Task 11).
 *
 * This container carries two refs, BOTH kept as legitimate allowed refs per CLAUDE.md §3 (documented at
 * their declaration): `inputRef` wraps the hidden `<input type="file">` DOM node — the only way to reset a
 * file input so the same file can be re-picked — and `previewUrlsRef` is external-resource-lifecycle
 * bookkeeping for `URL.createObjectURL`/`revokeObjectURL` (never read to drive rendering; the grid renders
 * each item's preview from the queue hook's own `previewUri` state). Neither is the render-mutated /
 * state-in-a-ref smell this task eliminates elsewhere. These tests pin the observable behavior those refs
 * exist to support, so a future "simplify away the ref" change that breaks it fails loudly:
 *  - the hidden input (reached via its label) is the add control — `type=file`, `multiple`, `hidden`;
 *  - picking files enqueues each one with a minted preview URL and resets the input's value;
 *  - a file's preview URL is revoked once its upload resolves and the item leaves the "pending" set;
 *  - every still-tracked preview URL is revoked on unmount (a file still mid-flight when the user navigates
 *    away must not leak its object URL).
 *
 * They also pin U6's CANCEL-SAFE replace (upload-first, then swap): pressing Replace opens the dedicated
 * replacement picker WITHOUT deleting anything, a cancelled dialog (no `change` event) and a failed upload
 * both leave the original photo intact, a confirmed replacement deletes exactly the replaced photo (and never
 * reorders, so the lowest-sort-order cover rule is untouched), and Replace at the photo cap refuses with
 * actionable copy instead of destroying the original for a swap that cannot land.
 *
 * The generated client's hooks (`useRecipePhotos`, `useDeleteRecipePhoto`, `useReorderRecipePhotos` and the presign /
 * confirm mutations) are doubled at `@kitchensink/recipe-service-client/hooks` — the package boundary, never another
 * workspace's internal path. The REAL `useRecipePhotoUpload` and `useRecipePhotoUploadQueue` run on top, so the
 * queued→uploading→ok/failed lifecycle the cleanup effect reacts to is authentic, not asserted-via-mock.
 */
import { UnexpectedResponseError } from '@kitchensink/recipe-service-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const {
    photosQueryMock,
    deletePhotoMock,
    reorderPhotoMock,
    uploadState,
    createUploadUrlMutation,
    confirmUploadMutation,
} = vi.hoisted(() => {
    // Per-test knobs for the doubled presign mutation: `stuck` never settles (a file still mid-flight when the
    // container unmounts / while a swap must stay uncommitted); `fail` rejects it (the REAL upload hook turns
    // that into a `failed` verdict, so the queue marks the file `failed`).
    const state = { stuck: false, fail: false, lastStep: [] as Error[] };

    return {
        photosQueryMock: vi.fn(),
        deletePhotoMock: vi.fn(),
        reorderPhotoMock: vi.fn(),
        uploadState: state,
        createUploadUrlMutation: {
            mutateAsync: async (): Promise<{ uploadUrl: string; key: string }> => {
                if (state.stuck) {
                    return new Promise<{ uploadUrl: string; key: string }>(() => undefined);
                }

                if (state.fail) {
                    throw new Error('presign refused');
                }

                return { uploadUrl: 'https://s3.example/put', key: 'k1' };
            },
        },
        // Each queued error answers one call of the last step; with none left the step succeeds.
        confirmUploadMutation: {
            mutateAsync: (): Promise<undefined> => {
                const error = state.lastStep.shift();

                return error === undefined ? Promise.resolve(undefined) : Promise.reject(error);
            },
        },
    };
});

vi.mock('@kitchensink/recipe-service-client/hooks', () => ({
    // U5 — the analytics emitter's context read; a resolved stub keeps emission inert in leaf tests.
    useRecipeServiceClient: () => ({ emitAnalyticsEvents: async () => undefined }),
    useRecipePhotos: photosQueryMock,
    useDeleteRecipePhoto: deletePhotoMock,
    useReorderRecipePhotos: reorderPhotoMock,
    // The REAL `useRecipePhotoUpload` runs on these two mutations (presign, confirm), so the queue is driven by an
    // authentic upload lifecycle. Stable objects, as TanStack's `useMutation` result is stable across renders.
    useCreatePhotoUploadUrl: () => createUploadUrlMutation,
    useConfirmPhotoUpload: () => confirmUploadMutation,
}));

const { RecipePhotoUploaderContainer } = await import('../RecipePhotoUploaderContainer.js');
const { useRecipePhotoManager } = await import('@commise/features-recipes/hooks');

/** The uploader over the real photo session, as the editor hands it one (`useEditorPhotos`): it no longer owns one. */
function Managed({ recipeId, title = '' }: { readonly recipeId: string; readonly title?: string }) {
    const manager = useRecipePhotoManager({ recipeId });

    return <RecipePhotoUploaderContainer recipeId={recipeId} title={title} cuisine="" manager={manager} />;
}

const createObjectURL = vi.fn();
const revokeObjectURL = vi.fn();

function makeFile(name: string): File {
    return new File(['x'], name, { type: 'image/png' });
}

beforeEach(() => {
    let nextUrl = 0;
    createObjectURL.mockReset().mockImplementation(() => `blob:preview-${(nextUrl += 1)}`);
    revokeObjectURL.mockReset();
    (URL as unknown as { createObjectURL: typeof createObjectURL }).createObjectURL = createObjectURL;
    (URL as unknown as { revokeObjectURL: typeof revokeObjectURL }).revokeObjectURL = revokeObjectURL;

    // The real upload hook PUTs the file to the presigned URL between presign and confirm.
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }));
    uploadState.stuck = false;
    uploadState.fail = false;
    uploadState.lastStep = [];
    photosQueryMock.mockReset().mockReturnValue({ data: [] });
    deletePhotoMock.mockReset().mockReturnValue({ mutate: vi.fn(), isPending: false, variables: undefined });
    reorderPhotoMock.mockReset().mockReturnValue({ mutate: vi.fn(), isPending: false, variables: undefined });
});

const threeConfirmedPhotos = [
    { id: 'ph_1', url: 'https://cdn.example/1.jpg', order: 1, recipeId: 'rec_1', createdAt: '' },
    { id: 'ph_2', url: 'https://cdn.example/2.jpg', order: 2, recipeId: 'rec_1', createdAt: '' },
    { id: 'ph_3', url: 'https://cdn.example/3.jpg', order: 3, recipeId: 'rec_1', createdAt: '' },
];

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

/** A photo tile's menu button: the cover's name says so (2026-10-17). */
const tileName = (index: number): string =>
    index === 1 ? 'Actions for photo 1, the cover' : `Actions for photo ${index}`;

/** Open a photo tile's ⋯ menu and choose an item (2026-10-17: every photo action lives in that menu). */
async function chooseFromTile(user: ReturnType<typeof userEvent.setup>, trigger: string, item: string): Promise<void> {
    await user.click(screen.getByRole('button', { name: trigger }));
    await user.click(await screen.findByRole('menuitem', { name: item }));
}

describe('RecipePhotoUploaderContainer (web) — the add control (inputRef)', () => {
    it('renders the hidden, multi-select file input as the labeled add control', () => {
        render(<Managed recipeId="rec_1" />);

        const input = screen.getByLabelText('Add photo') as HTMLInputElement;
        expect(input.type).toBe('file');
        expect(input.multiple).toBe(true);
        expect(input.hidden).toBe(true);
        expect(input.accept).toBe('image/*');
    });

    it('enqueues every picked file with a minted preview URL and resets the input', async () => {
        // Stuck (never-resolving) upload so the queued item stays visible (not folded into the confirmed
        // `photos` list) long enough to assert its render — the enqueue mechanics are what this test pins,
        // not the upload's own resolution (covered by the cleanup tests below).
        uploadState.stuck = true;
        const user = userEvent.setup();
        render(<Managed recipeId="rec_1" />);

        const input = screen.getByLabelText('Add photo') as HTMLInputElement;
        const file = makeFile('a.png');
        await user.upload(input, file);

        expect(createObjectURL).toHaveBeenCalledWith(file);
        expect(input.value).toBe('');
        expect(await screen.findByRole('img', { name: 'Photo a.png' })).toBeTruthy();
    });

    it('enqueues multiple picked files together', async () => {
        uploadState.stuck = true;
        const user = userEvent.setup();
        render(<Managed recipeId="rec_1" />);

        const input = screen.getByLabelText('Add photo') as HTMLInputElement;
        const files = [makeFile('a.png'), makeFile('b.png')];
        await user.upload(input, files);

        expect(createObjectURL).toHaveBeenCalledTimes(2);
        expect(await screen.findByRole('img', { name: 'Photo a.png' })).toBeTruthy();
        expect(screen.getByRole('img', { name: 'Photo b.png' })).toBeTruthy();
    });
});

/**
 * ⛔ A PICK LARGER THAN THE REMAINING SLOTS IS REFUSED WHOLE, AND NOTHING IT MINTED OUTLIVES THE REFUSAL.
 *
 * `<input multiple>` cannot bound how many files a cook chooses, and the add control is hidden only AT the cap,
 * so one pick can carry more than fits. The queue used to keep what fit and drop the rest silently; the preview
 * URLs minted for the dropped files were never tracked, so nothing ever revoked them. The queue now refuses the
 * batch whole and says how many would fit, and this container must release every URL it minted for it.
 */
describe('RecipePhotoUploaderContainer (web) — a pick past the photo cap', () => {
    const photosHeld = (count: number) =>
        Array.from({ length: count }, (_unused, index) => ({
            id: `ph_${index + 1}`,
            url: `https://cdn.example/${index + 1}.jpg`,
            order: index + 1,
            recipeId: 'rec_1',
            createdAt: '',
        }));

    it('queues NONE of the pick, revokes every URL it minted, and says how many would fit', async () => {
        uploadState.stuck = true;
        photosQueryMock.mockReturnValue({ data: photosHeld(8) });
        const user = userEvent.setup();
        render(<Managed recipeId="rec_1" />);

        const input = screen.getByLabelText('Add photo') as HTMLInputElement;
        await user.upload(input, [makeFile('a.png'), makeFile('b.png'), makeFile('c.png')]);

        expect(screen.getByRole('alert')).toHaveTextContent(
            'That’s more photos than this recipe can hold — you can add 2 more.',
        );
        expect(screen.queryByRole('img', { name: /^Photo [abc]\.png$/ })).toBeNull();

        const minted = createObjectURL.mock.results.map((result) => result.value as string);

        expect(minted).toHaveLength(3);
        expect(revokeObjectURL.mock.calls.map(([url]) => url as string).sort()).toEqual([...minted].sort());
        expect(input.value).toBe('');
    });

    it('clears the refusal once a pick that fits is accepted', async () => {
        uploadState.stuck = true;
        photosQueryMock.mockReturnValue({ data: photosHeld(9) });
        const user = userEvent.setup();
        render(<Managed recipeId="rec_1" />);

        const input = screen.getByLabelText('Add photo') as HTMLInputElement;
        await user.upload(input, [makeFile('a.png'), makeFile('b.png')]);
        expect(screen.getByRole('alert')).toHaveTextContent('you can add 1 more.');

        await user.upload(input, makeFile('c.png'));

        expect(await screen.findByRole('img', { name: 'Photo c.png' })).toBeTruthy();
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('clears the refusal when a photo is removed, which is the room it asked for', async () => {
        const deleteMutate = vi.fn();
        deletePhotoMock.mockReturnValue({ mutate: deleteMutate, isPending: false, variables: undefined });
        photosQueryMock.mockReturnValue({ data: photosHeld(9) });
        const user = userEvent.setup();
        render(<Managed recipeId="rec_1" />);

        await user.upload(screen.getByLabelText('Add photo'), [makeFile('a.png'), makeFile('b.png')]);
        expect(screen.getByRole('alert')).toBeTruthy();

        await chooseFromTile(user, 'Actions for photo 1, the cover', 'Remove');

        expect(screen.queryByRole('alert')).toBeNull();
    });
});

describe('RecipePhotoUploaderContainer (web) — preview URL cleanup (previewUrlsRef)', () => {
    it("revokes a file's preview URL once its upload resolves (no longer pending)", async () => {
        const user = userEvent.setup();
        render(<Managed recipeId="rec_1" />);

        const input = screen.getByLabelText('Add photo') as HTMLInputElement;
        await user.upload(input, makeFile('a.png'));

        const mintedUrl = createObjectURL.mock.results[0]?.value as string;
        await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith(mintedUrl));
    });

    it('does NOT revoke a preview URL while its file is still mid-flight (uploading)', async () => {
        uploadState.stuck = true;
        const user = userEvent.setup();
        render(<Managed recipeId="rec_1" />);

        const input = screen.getByLabelText('Add photo') as HTMLInputElement;
        await user.upload(input, makeFile('stuck.png'));

        await waitFor(() => expect(screen.getByRole('status', { name: 'Uploading…' })).toBeTruthy());
        expect(revokeObjectURL).not.toHaveBeenCalled();
    });

    it('revokes every still-tracked preview URL on unmount (a file still mid-flight when navigating away)', async () => {
        uploadState.stuck = true;
        const user = userEvent.setup();
        const { unmount } = render(<Managed recipeId="rec_1" />);

        const input = screen.getByLabelText('Add photo') as HTMLInputElement;
        await user.upload(input, makeFile('stuck.png'));
        await waitFor(() => expect(screen.getByRole('status', { name: 'Uploading…' })).toBeTruthy());

        const mintedUrl = createObjectURL.mock.results[0]?.value as string;
        expect(revokeObjectURL).not.toHaveBeenCalled();

        act(() => unmount());

        expect(revokeObjectURL).toHaveBeenCalledWith(mintedUrl);
    });
});

describe('RecipePhotoUploaderContainer (web) — delete', () => {
    it('deletes a confirmed photo through useDeleteRecipePhoto, scoped to this recipe', async () => {
        const mutate = vi.fn();
        deletePhotoMock.mockReturnValue({ mutate, isPending: false, variables: undefined });
        photosQueryMock.mockReturnValue({
            data: [{ id: 'ph_1', url: 'https://cdn.example/1.jpg', order: 1, recipeId: 'rec_1', createdAt: '' }],
        });
        const user = userEvent.setup();
        render(<Managed recipeId="rec_1" />);

        await chooseFromTile(user, 'Actions for photo 1, the cover', 'Remove');

        expect(mutate).toHaveBeenCalledWith({ id: 'rec_1', photoId: 'ph_1' }, expect.any(Object));
    });
});

describe('RecipePhotoUploaderContainer (web) — set cover (U6)', () => {
    it('reorders the chosen photo to index 0 (cover = lowest sort order), rest keeping their order', async () => {
        const mutate = vi.fn();
        reorderPhotoMock.mockReturnValue({ mutate, isPending: false, variables: undefined });
        photosQueryMock.mockReturnValue({ data: threeConfirmedPhotos });
        const user = userEvent.setup();
        render(<Managed recipeId="rec_1" />);

        // ph_1 is the current cover (index 0, checked); choosing ph_3 must move it to the front.
        await chooseFromTile(user, 'Actions for photo 3', 'Set as cover');

        expect(mutate).toHaveBeenCalledWith(
            { id: 'rec_1', photoIds: ['ph_3', 'ph_1', 'ph_2'] },
            expect.objectContaining({ onError: expect.any(Function) }),
        );
    });
});

describe('RecipePhotoUploaderContainer (web) — cancel-safe replace (U6)', () => {
    /** Arrange the three-photo recipe + a delete double, and open the replacement picker for `photoIndex`. */
    async function startReplace(photoIndex: number): Promise<{
        deleteMutate: ReturnType<typeof vi.fn>;
        reorderMutate: ReturnType<typeof vi.fn>;
        clickSpy: ReturnType<typeof vi.spyOn>;
        user: ReturnType<typeof userEvent.setup>;
    }> {
        const deleteMutate = vi.fn();
        const reorderMutate = vi.fn();
        deletePhotoMock.mockReturnValue({ mutate: deleteMutate, isPending: false, variables: undefined });
        reorderPhotoMock.mockReturnValue({ mutate: reorderMutate, isPending: false, variables: undefined });
        photosQueryMock.mockReturnValue({ data: threeConfirmedPhotos });
        // `.click()` on a hidden file input would try to open a real dialog jsdom has no notion of; the pick
        // itself is simulated by firing a change on that same input (or NOT firing one, to model a cancel).
        const clickSpy = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
        const user = userEvent.setup();
        render(<Managed recipeId="rec_1" />);

        await chooseFromTile(user, tileName(photoIndex), 'Replace');

        return { deleteMutate, reorderMutate, clickSpy, user };
    }

    it('opens the replacement picker WITHOUT deleting anything first', async () => {
        const { deleteMutate, clickSpy } = await startReplace(2);

        // The regression this pins: the old wiring deleted the photo up-front, so the original was already
        // gone before the user had picked (or cancelled) anything.
        expect(clickSpy).toHaveBeenCalled();
        expect(deleteMutate).not.toHaveBeenCalled();
        expect(screen.getByRole('img', { name: 'Recipe photo 2' })).toBeTruthy();
    });

    it('leaves the original untouched when the user CANCELS the picker (no change event)', async () => {
        const { deleteMutate } = await startReplace(2);

        // A cancelled file dialog fires no `change` — nothing at all should have happened.
        expect(deleteMutate).not.toHaveBeenCalled();
        expect(screen.getByRole('img', { name: 'Recipe photo 1' })).toBeTruthy();
        expect(screen.getByRole('img', { name: 'Recipe photo 2' })).toBeTruthy();
        expect(screen.getByRole('img', { name: 'Recipe photo 3' })).toBeTruthy();
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('does not delete the original while the replacement upload is still in flight', async () => {
        uploadState.stuck = true;
        const { deleteMutate, user } = await startReplace(2);

        await user.upload(screen.getByLabelText('Choose a replacement photo'), makeFile('new.png'));

        await waitFor(() => expect(screen.getByRole('status', { name: 'Uploading…' })).toBeTruthy());
        expect(deleteMutate).not.toHaveBeenCalled();
        expect(screen.getByRole('img', { name: 'Recipe photo 2' })).toBeTruthy();
    });

    it('leaves the original untouched when the replacement upload FAILS', async () => {
        uploadState.fail = true;
        const { deleteMutate, user } = await startReplace(2);

        await user.upload(screen.getByLabelText('Choose a replacement photo'), makeFile('new.png'));

        // The failed slot's alert is named by its status and its reason (designer ruling 2026-11-11), so match the status.
        await waitFor(() => expect(screen.getByRole('alert', { name: /^Upload failed/u })).toBeTruthy());
        expect(deleteMutate).not.toHaveBeenCalled();
        expect(screen.getByRole('img', { name: 'Recipe photo 2' })).toBeTruthy();
    });

    it('deletes exactly the replaced photo once its replacement has been confirmed', async () => {
        const { deleteMutate, reorderMutate, user } = await startReplace(2);

        await user.upload(screen.getByLabelText('Choose a replacement photo'), makeFile('new.png'));

        await waitFor(() => expect(deleteMutate).toHaveBeenCalledTimes(1));
        expect(deleteMutate).toHaveBeenCalledWith({ id: 'rec_1', photoId: 'ph_2' }, expect.any(Object));
        // Cover semantics are untouched by a replace: the cover is still resolved as the lowest-sort-order
        // photo, so replacing one never reorders (and never silently reassigns the cover).
        expect(reorderMutate).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: 'Actions for photo 1, the cover' })).toBeInTheDocument();
    });

    it('replaces the COVER photo without reordering — the cover stays the lowest-sort-order photo', async () => {
        const { deleteMutate, reorderMutate, user } = await startReplace(1);

        await user.upload(screen.getByLabelText('Choose a replacement photo'), makeFile('new-cover.png'));

        await waitFor(() => expect(deleteMutate).toHaveBeenCalledTimes(1));
        expect(deleteMutate).toHaveBeenCalledWith({ id: 'rec_1', photoId: 'ph_1' }, expect.any(Object));
        expect(reorderMutate).not.toHaveBeenCalled();
    });

    it('refuses a replacement the queue turns away after the picker opened — revokes its preview, says why, deletes nothing', async () => {
        // The Replace press checks for a free slot, but the pick lands on a LATER render: if the confirmed photos
        // refetch fills the last slot while the dialog is open, the queue refuses the replacement. That refusal must
        // release the preview URL minted for it and tell the cook, exactly as a refused Add pick does.
        const deleteMutate = vi.fn();
        deletePhotoMock.mockReturnValue({ mutate: deleteMutate, isPending: false, variables: undefined });
        const photos = (count: number) =>
            Array.from({ length: count }, (_unused, index) => ({
                id: `ph_${index + 1}`,
                url: `https://cdn.example/${index + 1}.jpg`,
                order: index + 1,
                recipeId: 'rec_1',
                createdAt: '',
            }));
        photosQueryMock.mockReturnValue({ data: photos(9) });
        vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
        const user = userEvent.setup();
        const { rerender } = render(<Managed recipeId="rec_1" />);

        await chooseFromTile(user, 'Actions for photo 3', 'Replace');
        expect(screen.queryByRole('alert')).toBeNull();

        photosQueryMock.mockReturnValue({ data: photos(10) });
        rerender(<Managed recipeId="rec_1" />);
        await user.upload(screen.getByLabelText('Choose a replacement photo'), makeFile('late.png'));

        expect(screen.getByRole('alert')).toHaveTextContent(
            'Remove a photo first — replacing needs room for the new one.',
        );

        const minted = createObjectURL.mock.results.map((result) => result.value as string);

        expect(minted).toHaveLength(1);
        expect(revokeObjectURL).toHaveBeenCalledWith(minted[0]);
        expect(deleteMutate).not.toHaveBeenCalled();
    });

    it('refuses to replace at the photo cap (a lossless swap needs a free slot) and deletes nothing', async () => {
        const deleteMutate = vi.fn();
        deletePhotoMock.mockReturnValue({ mutate: deleteMutate, isPending: false, variables: undefined });
        photosQueryMock.mockReturnValue({
            data: Array.from({ length: 10 }, (_unused, index) => ({
                id: `ph_${index + 1}`,
                url: `https://cdn.example/${index + 1}.jpg`,
                order: index + 1,
                recipeId: 'rec_1',
                createdAt: '',
            })),
        });
        const clickSpy = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
        const user = userEvent.setup();
        render(<Managed recipeId="rec_1" />);

        await chooseFromTile(user, 'Actions for photo 3', 'Replace');

        expect(screen.getByRole('alert')).toHaveTextContent(
            'Remove a photo first — replacing needs room for the new one.',
        );
        expect(deleteMutate).not.toHaveBeenCalled();
        expect(clickSpy).not.toHaveBeenCalled();

        // Following the advice retires it: the message must not keep claiming there is no room once the user
        // has made some.
        await chooseFromTile(user, 'Actions for photo 1, the cover', 'Remove');

        expect(deleteMutate).toHaveBeenCalledWith({ id: 'rec_1', photoId: 'ph_1' }, expect.any(Object));
        expect(screen.queryByRole('alert')).toBeNull();
    });
});

describe('RecipePhotoUploaderContainer (web) — a failed last step', () => {
    it('says the file type is not supported, and offers no Retry, when the file can never be a photo', async () => {
        uploadState.lastStep = [new UnexpectedResponseError(422)];
        const user = userEvent.setup();
        render(<Managed recipeId="rec_1" />);

        await user.upload(screen.getByLabelText('Add photo'), makeFile('a.png'));

        await waitFor(() => {
            expect(
                screen.getByRole('alert', {
                    name: /That file type isn’t supported\. Use a JPEG, PNG, or WebP photo\./u,
                }),
            ).toBeTruthy();
        });
        expect(screen.queryByRole('button', { name: /Retry/u })).toBeNull();
    });

    it('offers Retry after any other fault, and Retry uploads the file', async () => {
        uploadState.lastStep = [new UnexpectedResponseError(500)];
        const lastStep = vi.spyOn(confirmUploadMutation, 'mutateAsync');
        const user = userEvent.setup();
        render(<Managed recipeId="rec_1" />);

        await user.upload(screen.getByLabelText('Add photo'), makeFile('a.png'));
        await user.click(await screen.findByRole('button', { name: 'Retry upload of a.png' }));

        await waitFor(() => {
            expect(lastStep).toHaveBeenCalledTimes(2);
        });
        await waitFor(() => {
            expect(screen.queryByRole('alert')).toBeNull();
        });
        lastStep.mockRestore();
    });
});
