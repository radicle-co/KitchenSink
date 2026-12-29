/**
 * What the phone's photo grid says when the last step of an upload fails: a file that can never be a photo gets the
 * file-type sentence and no Retry; any other fault gets "Upload failed" with a Retry that works.
 *
 * The real photo session (`useRecipePhotoManager`) runs over the client's hooks, doubled at the package boundary.
 */
import { UnexpectedResponseError } from '@kitchensink/recipe-service-client';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useRecipePhotoManager } from '../../hooks/useRecipePhotoManager.js';
import { RecipePhotoManager } from '../RecipePhotoManager.native.js';
import { render } from '@commise/ui/testing/tamagui';

const { lastStep } = vi.hoisted(() => ({ lastStep: vi.fn() }));

vi.mock('@kitchensink/recipe-service-client/hooks', () => ({
    useRecipeServiceClient: () => ({ emitAnalyticsEvents: () => Promise.resolve() }),
    useRecipePhotos: () => ({ data: [] }),
    useDeleteRecipePhoto: () => ({ mutate: vi.fn(), isPending: false, variables: undefined }),
    useReorderRecipePhotos: () => ({ mutate: vi.fn(), isPending: false, variables: undefined }),
    useCreatePhotoUploadUrl: () => ({
        mutateAsync: () => Promise.resolve({ uploadUrl: 'https://s3.example/put', key: 'k' }),
    }),
    useConfirmPhotoUpload: () => ({ mutateAsync: lastStep }),
}));

/** The grid over the real photo session, with a button that stands for the picker. */
function Managed() {
    const session = useRecipePhotoManager({ recipeId: 'rec_1' });

    return (
        <>
            <button
                type="button"
                onClick={() =>
                    session.enqueuePicked(
                        [{ blob: new Blob(['x']), fileName: 'a.png', contentType: 'image/png', fileSize: 1 }],
                        'add',
                    )
                }
            >
                pick
            </button>
            <RecipePhotoManager
                photos={session.photos}
                onRemovePhoto={session.removePhoto}
                uploading={session.uploading}
                queueItems={session.queue.items}
                onRetryQueueItem={session.queue.retry}
                onRemoveQueueItem={session.queue.remove}
            />
        </>
    );
}

beforeEach(() => {
    lastStep.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }));
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe('the photo grid (native) — a failed last step', () => {
    it('says the file type is not supported, and offers no Retry, when the file can never be a photo', async () => {
        lastStep.mockRejectedValueOnce(new UnexpectedResponseError(422));
        const { container } = render(<Managed />);

        fireEvent.click(screen.getByRole('button', { name: 'pick' }));

        await waitFor(() => {
            expect(container.textContent).toContain('That file type isn’t supported. Use a JPEG, PNG, or WebP photo.');
        });
        expect(screen.queryByRole('button', { name: /Retry/u })).toBeNull();
    });

    it('offers Retry after any other fault, and Retry uploads the file', async () => {
        lastStep.mockRejectedValueOnce(new UnexpectedResponseError(500));
        const { container } = render(<Managed />);

        fireEvent.click(screen.getByRole('button', { name: 'pick' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Retry upload of a.png' }));

        await waitFor(() => {
            expect(lastStep).toHaveBeenCalledTimes(2);
        });
        expect(container.textContent).not.toContain('Upload failed');
    });
});
