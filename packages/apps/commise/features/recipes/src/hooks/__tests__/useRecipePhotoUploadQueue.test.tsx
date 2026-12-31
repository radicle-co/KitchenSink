/**
 * Tests for {@link useRecipePhotoUploadQueue} — the per-file upload QUEUE layer driven above the existing
 * single-flight {@link useRecipePhotoUpload} hook (w3/e4). Composes the REAL `useRecipePhotoUpload` (with
 * only its `useCreatePhotoUploadUrl`/`useConfirmPhotoUpload`/`fetch` dependencies mocked, exactly like
 * `useRecipePhotoUpload.test.tsx`) so these tests prove the queue drives the ACTUAL single-flight hook
 * correctly, not a hand-rolled stand-in that could silently diverge from its real state-transition timing.
 *
 * Pins the contract the step-4 grid depends on: (1) `enqueue` drives `upload` once per file, SEQUENTIALLY —
 * the second file's presign call never fires until the first file's full presign→PUT→confirm sequence has
 * settled; (2) each file's status transitions `queued` → `uploading` → `ok`/`failed` as its underlying
 * upload resolves/rejects; (3) `retry(fileId)` re-runs ONLY the failed file, flipping it `uploading` → `ok`,
 * and is a no-op for any other status; (4) `remove(fileId)` drops exactly that item; (5) the 10-photo cap
 * (confirmed + active queue items) caps/rejects an `enqueue` call that would exceed it; (6) client-side
 * pre-validation (REQ-011/REQ-012) admits an oversized/disallowed-type file straight into `failed` — with
 * the caller's localized copy — WITHOUT ever calling `uploader.upload` (so presign never fires), and
 * `retry` on such a file re-validates rather than blindly re-driving it.
 *
 * The mutation lens: a broken "start next" or "settle" effect (interleaved uploads, retrying the wrong file,
 * losing track of which file is active, double-counting the cap) fails these assertions, not just a
 * happy-path smoke test.
 */
import { UnexpectedResponseError } from '@kitchensink/recipe-service-client';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { useCreatePhotoUploadUrlMock, useConfirmPhotoUploadMock } = vi.hoisted(() => ({
    useCreatePhotoUploadUrlMock: vi.fn(),
    useConfirmPhotoUploadMock: vi.fn(),
}));

vi.mock('@kitchensink/recipe-service-client/hooks', () => ({
    // U5 — the analytics emitter's context read; a resolved stub keeps emission inert in leaf tests.
    useRecipeServiceClient: () => ({ emitAnalyticsEvents: async () => undefined }),
    useCreatePhotoUploadUrl: useCreatePhotoUploadUrlMock,
    useConfirmPhotoUpload: useConfirmPhotoUploadMock,
}));

import { MAX_RECIPE_PHOTO_UPLOAD_BYTES } from '@kitchensink/recipe-core';

import { MAX_RECIPE_PHOTOS } from '../../photos/model.js';
import { useRecipePhotoUpload } from '../useRecipePhotoUpload.js';
import { useRecipePhotoUploadQueue } from '../useRecipePhotoUploadQueue.js';
import type {
    RecipePhotoQueueFile,
    RecipePhotoQueueHold,
    RecipePhotoValidationMessages,
} from '../useRecipePhotoUploadQueue.js';

const UPLOAD_ERROR = 'We couldn’t upload that photo.';
const RECIPE_ID = 'rec_1';
const VALIDATION_MESSAGES: RecipePhotoValidationMessages = {
    tooLarge: 'That photo is larger than 5 MB.',
    badType: 'That file type isn’t supported.',
};

/** A minimal, complete queue file input. */
function makeQueueFile(overrides: Partial<RecipePhotoQueueFile> = {}): RecipePhotoQueueFile {
    return {
        blob: new Blob(['bytes'], { type: 'image/png' }),
        fileName: 'dinner.png',
        contentType: 'image/png',
        fileSize: 5,
        ...overrides,
    };
}

/** A presign `mutateAsync` double that returns a fresh, independently-resolvable promise per call. */
function makeControllablePresign(): {
    mutateAsync: ReturnType<typeof vi.fn>;
    resolveNext: (value: { uploadUrl: string; key: string }) => void;
} {
    const pending: Array<(value: { uploadUrl: string; key: string }) => void> = [];
    const mutateAsync = vi.fn(
        () =>
            new Promise<{ uploadUrl: string; key: string }>((resolve) => {
                pending.push(resolve);
            }),
    );

    return {
        mutateAsync,
        resolveNext: (value) => {
            const resolve = pending.shift();

            if (resolve === undefined) {
                throw new Error('No pending presign call to resolve');
            }

            resolve(value);
        },
    };
}

/** Composes the real `useRecipePhotoUpload` with the queue under test — the exact production wiring. */
function useHarness(confirmedCount: number) {
    const uploader = useRecipePhotoUpload(RECIPE_ID, UPLOAD_ERROR);
    const queue = useRecipePhotoUploadQueue(uploader, confirmedCount, VALIDATION_MESSAGES, 'none');

    return { uploader, queue };
}

const fetchMock = vi.fn();

beforeEach(() => {
    useCreatePhotoUploadUrlMock.mockReset();
    useConfirmPhotoUploadMock.mockReset();
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('useRecipePhotoUploadQueue — sequential drive + per-file status', () => {
    it('drives upload once per file, sequentially, marking each ok as it resolves', async () => {
        const presign = makeControllablePresign();
        const confirm = vi.fn().mockResolvedValue(undefined);
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign.mutateAsync });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: confirm });

        const { result } = renderHook(() => useHarness(0));
        const fileA = makeQueueFile({ fileName: 'a.png' });
        const fileB = makeQueueFile({ fileName: 'b.png' });

        act(() => {
            result.current.queue.enqueue([fileA, fileB]);
        });

        // File A's upload started synchronously off the enqueue-triggered "start next" effect; file B must
        // NOT have started — its presign call has not fired, and it is still `queued`.
        expect(presign.mutateAsync).toHaveBeenCalledTimes(1);
        expect(result.current.queue.items.find((item) => item.fileName === 'a.png')?.status).toBe('uploading');
        expect(result.current.queue.items.find((item) => item.fileName === 'b.png')?.status).toBe('queued');

        act(() => {
            presign.resolveNext({ uploadUrl: 'https://s3.example.com/put', key: 'kA' });
        });
        await waitFor(() => {
            expect(result.current.queue.items.find((item) => item.fileName === 'a.png')?.status).toBe('ok');
        });

        // ONLY once file A settled did file B's presign fire — never interleaved with A's.
        //
        // B's `uploading` is the SYNCHRONISATION POINT for the call-count assertion, not merely another
        // assertion, and the order of these two lines is load bearing. `uploading` is derived from
        // `activeFileId` (see `toPublicItems`), which "start next" sets in the same effect body immediately
        // before it calls `upload` — so once B renders `uploading`, B's presign has necessarily already
        // fired. Asserting the count first read the render the `waitFor` above returned on, which is the
        // commit where A became `ok` and `activeFileId` was cleared; "start next" only runs AFTER that
        // commit, so B is still `queued` there and the count is observed one commit too early. That window
        // is a single React commit — invisible to a user, but a coin flip for a synchronous assertion, and
        // it is what made this test fail under CI load while passing on an idle machine.
        await waitFor(() => {
            expect(result.current.queue.items.find((item) => item.fileName === 'b.png')?.status).toBe('uploading');
        });
        expect(presign.mutateAsync).toHaveBeenCalledTimes(2);

        act(() => {
            presign.resolveNext({ uploadUrl: 'https://s3.example.com/put', key: 'kB' });
        });
        await waitFor(() => {
            expect(result.current.queue.items.find((item) => item.fileName === 'b.png')?.status).toBe('ok');
        });
        expect(confirm).toHaveBeenCalledTimes(2);
    });

    it('marks a file failed with the localized error once its upload settles unsuccessfully', async () => {
        const presign = vi.fn().mockResolvedValue({ uploadUrl: 'https://s3.example.com/put', key: 'k1' });
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn() });
        fetchMock.mockResolvedValue({ ok: false, status: 500 });

        const { result } = renderHook(() => useHarness(0));

        act(() => {
            result.current.queue.enqueue([makeQueueFile({ fileName: 'fails.png' })]);
        });

        await waitFor(() => {
            expect(result.current.queue.items[0]?.status).toBe('failed');
        });
        expect(result.current.queue.items[0]?.errorMessage).toBe(UPLOAD_ERROR);
    });
});

describe('useRecipePhotoUploadQueue — retry', () => {
    it('re-runs only the failed file, flipping it uploading -> ok', async () => {
        const presign = vi.fn().mockResolvedValue({ uploadUrl: 'https://s3.example.com/put', key: 'k1' });
        const confirm = vi.fn().mockResolvedValue(undefined);
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: confirm });
        fetchMock.mockResolvedValueOnce({ ok: false, status: 500 }).mockResolvedValue({ ok: true, status: 200 });

        const failing = makeQueueFile({ fileName: 'fails.png' });
        const { result } = renderHook(() => useHarness(0));

        act(() => {
            result.current.queue.enqueue([failing]);
        });
        await waitFor(() => expect(result.current.queue.items[0]?.status).toBe('failed'));
        const fileId = result.current.queue.items[0]?.fileId;
        // Single file enqueued into a fresh queue — the reducer's monotonic counter starts at 1.
        expect(fileId).toBe(1);

        presign.mockClear();
        act(() => {
            result.current.queue.retry(fileId as number);
        });

        expect(presign).toHaveBeenCalledTimes(1);
        expect(presign).toHaveBeenCalledWith({
            id: RECIPE_ID,
            request: { fileName: 'fails.png', contentType: 'image/png', fileSize: 5 },
        });
        expect(result.current.queue.items[0]?.status).toBe('uploading');
        expect(result.current.queue.items[0]?.errorMessage).toBeUndefined();

        await waitFor(() => expect(result.current.queue.items[0]?.status).toBe('ok'));
        expect(confirm).toHaveBeenCalledTimes(1);
    });

    it('is a no-op when retrying a file that is not failed', async () => {
        const presign = vi.fn().mockResolvedValue({ uploadUrl: 'https://s3.example.com/put', key: 'k1' });
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn().mockResolvedValue(undefined) });

        const { result } = renderHook(() => useHarness(0));

        act(() => {
            result.current.queue.enqueue([makeQueueFile({ fileName: 'still-going.png' })]);
        });
        expect(result.current.queue.items[0]?.status).toBe('uploading');
        const fileId = result.current.queue.items[0]?.fileId as number;

        presign.mockClear();
        act(() => {
            result.current.queue.retry(fileId);
        });

        // Not failed — retry is a no-op; no additional presign call, status unchanged.
        expect(presign).not.toHaveBeenCalled();
        expect(result.current.queue.items[0]?.status).toBe('uploading');
    });
});

describe('useRecipePhotoUploadQueue — client-side pre-validation (REQ-011/REQ-012)', () => {
    it('admits an oversized file straight into failed, with the localized size error, and never calls upload', () => {
        const presign = vi.fn();
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn() });

        const { result } = renderHook(() => useHarness(0));
        const oversized = makeQueueFile({ fileName: 'huge.png', fileSize: MAX_RECIPE_PHOTO_UPLOAD_BYTES + 1 });

        act(() => {
            result.current.queue.enqueue([oversized]);
        });

        expect(result.current.queue.items[0]?.status).toBe('failed');
        expect(result.current.queue.items[0]?.errorMessage).toBe(VALIDATION_MESSAGES.tooLarge);
        // The file never reached the transport layer — no presign call, not even attempted.
        expect(presign).not.toHaveBeenCalled();
    });

    it('admits a disallowed MIME type straight into failed, with the localized type error, and never calls upload', () => {
        const presign = vi.fn();
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn() });

        const { result } = renderHook(() => useHarness(0));
        const wrongType = makeQueueFile({ fileName: 'clip.gif', contentType: 'image/gif' });

        act(() => {
            result.current.queue.enqueue([wrongType]);
        });

        expect(result.current.queue.items[0]?.status).toBe('failed');
        expect(result.current.queue.items[0]?.errorMessage).toBe(VALIDATION_MESSAGES.badType);
        expect(presign).not.toHaveBeenCalled();
    });

    it.each([['image/jpeg'], ['image/png'], ['image/webp']] as const)(
        'admits each allowlisted type (%s) as queued/uploading, driving upload',
        (contentType) => {
            const presign = vi.fn(() => new Promise(() => undefined));
            useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign });
            useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn() });

            const { result } = renderHook(() => useHarness(0));

            act(() => {
                result.current.queue.enqueue([makeQueueFile({ fileName: `pic-${contentType}`, contentType })]);
            });

            // Passed validation — the single item became active and drove the underlying upload's presign call.
            expect(result.current.queue.items[0]?.status).toBe('uploading');
            expect(presign).toHaveBeenCalledTimes(1);
        },
    );

    it('does not block a second, VALID queued file behind an earlier validation-rejected one', () => {
        const presign = vi.fn(() => new Promise(() => undefined));
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn() });

        const { result } = renderHook(() => useHarness(0));
        const rejected = makeQueueFile({ fileName: 'huge.png', fileSize: MAX_RECIPE_PHOTO_UPLOAD_BYTES + 1 });
        const valid = makeQueueFile({ fileName: 'ok.png' });

        act(() => {
            result.current.queue.enqueue([rejected, valid]);
        });

        expect(result.current.queue.items.find((item) => item.fileName === 'huge.png')?.status).toBe('failed');
        // The rejected file never occupies "active", so the valid file starts immediately in the same tick.
        expect(result.current.queue.items.find((item) => item.fileName === 'ok.png')?.status).toBe('uploading');
        expect(presign).toHaveBeenCalledTimes(1);
    });

    it('retrying a validation-rejected file re-validates and stays failed, without calling upload', () => {
        const presign = vi.fn();
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn() });

        const { result } = renderHook(() => useHarness(0));
        const oversized = makeQueueFile({ fileName: 'huge.png', fileSize: MAX_RECIPE_PHOTO_UPLOAD_BYTES + 1 });

        act(() => {
            result.current.queue.enqueue([oversized]);
        });
        const fileId = result.current.queue.items[0]?.fileId as number;
        expect(result.current.queue.items[0]?.status).toBe('failed');

        act(() => {
            result.current.queue.retry(fileId);
        });

        // The file itself hasn't changed size — retry re-validates and rejects it again, still without ever
        // reaching the transport layer.
        expect(result.current.queue.items[0]?.status).toBe('failed');
        expect(result.current.queue.items[0]?.errorMessage).toBe(VALIDATION_MESSAGES.tooLarge);
        expect(presign).not.toHaveBeenCalled();
    });
});

/**
 * `retryable` — the discriminator the grid leaves gate their Retry control on. Retry re-validates BY DESIGN
 * (see the hook's admission-control note), so re-attempting a file the CLIENT rejected can never succeed: it
 * re-runs the identical pure check against the identical file and re-fails. Offering Retry there is a dead
 * affordance — the only meaningful action is Remove. A transport/server failure, by contrast, is exactly what
 * Retry exists for.
 *
 * Mutation lens: hard-coding `retryable: true` (or deriving it from `status === 'failed'`) fails the
 * validation cases; hard-coding `false` fails the transport case.
 */
describe('useRecipePhotoUploadQueue — retryable', () => {
    it('marks a TRANSPORT failure retryable', async () => {
        const presign = vi.fn().mockResolvedValue({ uploadUrl: 'https://s3.example.com/put', key: 'k1' });
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn() });
        fetchMock.mockResolvedValue({ ok: false, status: 500 });

        const { result } = renderHook(() => useHarness(0));

        act(() => {
            result.current.queue.enqueue([makeQueueFile({ fileName: 'fails.png' })]);
        });
        await waitFor(() => expect(result.current.queue.items[0]?.status).toBe('failed'));

        expect(result.current.queue.items[0]?.retryable).toBe(true);
    });

    it.each([
        ['oversized', { fileName: 'huge.png', fileSize: MAX_RECIPE_PHOTO_UPLOAD_BYTES + 1 }],
        ['disallowed-type', { fileName: 'clip.gif', contentType: 'image/gif' }],
    ] as const)('marks a client-VALIDATION rejection (%s) NOT retryable', (_label, overrides) => {
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: vi.fn() });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn() });

        const { result } = renderHook(() => useHarness(0));

        act(() => {
            result.current.queue.enqueue([makeQueueFile(overrides)]);
        });

        expect(result.current.queue.items[0]?.status).toBe('failed');
        expect(result.current.queue.items[0]?.retryable).toBe(false);
    });

    it('keeps a validation rejection NOT retryable across a retry (it re-validates and re-fails)', () => {
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: vi.fn() });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn() });

        const { result } = renderHook(() => useHarness(0));

        act(() => {
            result.current.queue.enqueue([
                makeQueueFile({ fileName: 'huge.png', fileSize: MAX_RECIPE_PHOTO_UPLOAD_BYTES + 1 }),
            ]);
        });
        const fileId = result.current.queue.items[0]?.fileId as number;

        act(() => {
            result.current.queue.retry(fileId);
        });

        expect(result.current.queue.items[0]?.retryable).toBe(false);
    });

    it('marks a still-pending (queued/uploading) item NOT retryable — there is nothing to retry', () => {
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: vi.fn(() => new Promise(() => undefined)) });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn() });

        const { result } = renderHook(() => useHarness(0));

        act(() => {
            result.current.queue.enqueue([makeQueueFile({ fileName: 'a.png' }), makeQueueFile({ fileName: 'b.png' })]);
        });

        expect(result.current.queue.items[0]?.status).toBe('uploading');
        expect(result.current.queue.items[0]?.retryable).toBe(false);
        expect(result.current.queue.items[1]?.status).toBe('queued');
        expect(result.current.queue.items[1]?.retryable).toBe(false);
    });

    it('clears retryable once a previously-failed file finally succeeds', async () => {
        const presign = vi.fn().mockResolvedValue({ uploadUrl: 'https://s3.example.com/put', key: 'k1' });
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn().mockResolvedValue(undefined) });
        fetchMock.mockResolvedValueOnce({ ok: false, status: 500 }).mockResolvedValue({ ok: true, status: 200 });

        const { result } = renderHook(() => useHarness(0));

        act(() => {
            result.current.queue.enqueue([makeQueueFile({ fileName: 'flaky.png' })]);
        });
        await waitFor(() => expect(result.current.queue.items[0]?.status).toBe('failed'));
        const fileId = result.current.queue.items[0]?.fileId as number;

        act(() => {
            result.current.queue.retry(fileId);
        });
        await waitFor(() => expect(result.current.queue.items[0]?.status).toBe('ok'));

        expect(result.current.queue.items[0]?.retryable).toBe(false);
    });
});

describe('useRecipePhotoUploadQueue — remove', () => {
    it('drops the item with the given fileId, leaving the rest untouched', () => {
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: vi.fn(() => new Promise(() => undefined)) });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn() });

        const { result } = renderHook(() => useHarness(0));

        act(() => {
            result.current.queue.enqueue([makeQueueFile({ fileName: 'a.png' }), makeQueueFile({ fileName: 'b.png' })]);
        });

        const removedId = result.current.queue.items.find((item) => item.fileName === 'a.png')?.fileId as number;
        act(() => {
            result.current.queue.remove(removedId);
        });

        expect(result.current.queue.items).toHaveLength(1);
        expect(result.current.queue.items[0]?.fileName).toBe('b.png');
    });
});

describe('useRecipePhotoUploadQueue — the per-file `onUploaded` continuation (U6 cancel-safe Replace)', () => {
    it('invokes onUploaded exactly once, and only AFTER the file’s confirm has resolved', async () => {
        const presign = makeControllablePresign();
        const confirm = vi.fn().mockResolvedValue(undefined);
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign.mutateAsync });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: confirm });

        const onUploaded = vi.fn();
        const { result } = renderHook(() => useHarness(0));

        act(() => {
            result.current.queue.enqueue([makeQueueFile({ fileName: 'replacement.png', onUploaded })]);
        });

        // Enqueued and mid-flight — the swap must NOT be committed yet (this is the whole point: nothing
        // destructive happens until the replacement is durably confirmed).
        expect(result.current.queue.items[0]?.status).toBe('uploading');
        expect(onUploaded).not.toHaveBeenCalled();

        act(() => {
            presign.resolveNext({ uploadUrl: 'https://s3.example.com/put', key: 'k1' });
        });
        await waitFor(() => expect(result.current.queue.items[0]?.status).toBe('ok'));

        expect(confirm).toHaveBeenCalledTimes(1);
        expect(onUploaded).toHaveBeenCalledTimes(1);
        // Ordering: the confirm landed BEFORE the continuation fired.
        expect(confirm.mock.invocationCallOrder[0]).toBeLessThan(onUploaded.mock.invocationCallOrder[0] as number);
    });

    it('never invokes onUploaded when the upload fails — and fires it on a later successful retry', async () => {
        const presign = vi.fn().mockResolvedValue({ uploadUrl: 'https://s3.example.com/put', key: 'k1' });
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn().mockResolvedValue(undefined) });
        fetchMock.mockResolvedValueOnce({ ok: false, status: 500 }).mockResolvedValue({ ok: true, status: 200 });

        const onUploaded = vi.fn();
        const { result } = renderHook(() => useHarness(0));

        act(() => {
            result.current.queue.enqueue([makeQueueFile({ fileName: 'flaky.png', onUploaded })]);
        });

        await waitFor(() => expect(result.current.queue.items[0]?.status).toBe('failed'));
        expect(onUploaded).not.toHaveBeenCalled();

        const fileId = result.current.queue.items[0]?.fileId as number;
        act(() => {
            result.current.queue.retry(fileId);
        });

        await waitFor(() => expect(result.current.queue.items[0]?.status).toBe('ok'));
        expect(onUploaded).toHaveBeenCalledTimes(1);
    });

    it('never invokes onUploaded for a file rejected by client-side validation', () => {
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: vi.fn() });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn() });

        const onUploaded = vi.fn();
        const { result } = renderHook(() => useHarness(0));

        act(() => {
            result.current.queue.enqueue([
                makeQueueFile({ fileName: 'huge.png', fileSize: MAX_RECIPE_PHOTO_UPLOAD_BYTES + 1, onUploaded }),
            ]);
        });

        expect(result.current.queue.items[0]?.status).toBe('failed');
        expect(onUploaded).not.toHaveBeenCalled();
    });

    it('never invokes onUploaded for a file removed from the queue while its upload was in flight', async () => {
        const presign = makeControllablePresign();
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign.mutateAsync });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn().mockResolvedValue(undefined) });

        const onUploaded = vi.fn();
        const { result } = renderHook(() => useHarness(0));

        act(() => {
            result.current.queue.enqueue([makeQueueFile({ fileName: 'abandoned.png', onUploaded })]);
        });
        const fileId = result.current.queue.items[0]?.fileId as number;

        act(() => {
            result.current.queue.remove(fileId);
        });
        act(() => {
            presign.resolveNext({ uploadUrl: 'https://s3.example.com/put', key: 'k1' });
        });

        // The user withdrew the file — its continuation (which would delete a confirmed photo) must never run.
        await waitFor(() => expect(result.current.queue.items).toHaveLength(0));
        expect(onUploaded).not.toHaveBeenCalled();
    });

    it('leaves a file without a continuation entirely unaffected', async () => {
        const presign = vi.fn().mockResolvedValue({ uploadUrl: 'https://s3.example.com/put', key: 'k1' });
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn().mockResolvedValue(undefined) });

        const { result } = renderHook(() => useHarness(0));

        act(() => {
            result.current.queue.enqueue([makeQueueFile({ fileName: 'plain.png' })]);
        });

        await waitFor(() => expect(result.current.queue.items[0]?.status).toBe('ok'));
    });
});

/**
 * REWRITTEN (the first case used to assert that a 5-file pick with 2 slots left queued `1.png` and `2.png`).
 * That truncation WAS the defect: the other three files were dropped without a word, and the web container had
 * already minted an object URL for each that nothing would ever revoke. A batch is now admitted whole or refused
 * whole, and `enqueue` RETURNS the verdict so the caller can release what it minted and tell the cook.
 *
 * The second case used to assert `useCreatePhotoUploadUrlMock` was called, which proved only that the harness
 * rendered; it now asserts the verdict.
 */
describe('useRecipePhotoUploadQueue — max-10 cap', () => {
    beforeEach(() => {
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: vi.fn(() => new Promise(() => undefined)) });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn() });
    });

    it('refuses a batch larger than the remaining slots WHOLE, queuing none of it', () => {
        // 8 photos already confirmed — only 2 more slots available.
        const { result } = renderHook(() => useHarness(MAX_RECIPE_PHOTOS - 2));
        let verdict: unknown;

        act(() => {
            verdict = result.current.queue.enqueue([
                makeQueueFile({ fileName: '1.png' }),
                makeQueueFile({ fileName: '2.png' }),
                makeQueueFile({ fileName: '3.png' }),
            ]);
        });

        expect(verdict).toEqual({ status: 'overCap', remaining: 2 });
        expect(result.current.queue.items).toHaveLength(0);
    });

    it('accepts a batch that exactly fills the remaining slots', () => {
        const { result } = renderHook(() => useHarness(MAX_RECIPE_PHOTOS - 2));
        let verdict: unknown;

        act(() => {
            verdict = result.current.queue.enqueue([
                makeQueueFile({ fileName: '1.png' }),
                makeQueueFile({ fileName: '2.png' }),
            ]);
        });

        expect(verdict).toEqual({ status: 'accepted' });
        expect(result.current.queue.items.map((item) => item.fileName)).toEqual(['1.png', '2.png']);
    });

    it('refuses any enqueue once already at the cap, reporting nothing left', () => {
        const { result } = renderHook(() => useHarness(MAX_RECIPE_PHOTOS));
        let verdict: unknown;

        act(() => {
            verdict = result.current.queue.enqueue([makeQueueFile()]);
        });

        expect(verdict).toEqual({ status: 'overCap', remaining: 0 });
        expect(result.current.queue.items).toHaveLength(0);
    });

    it('counts a validation-FAILED item against the cap — it still holds a grid cell until removed', () => {
        const { result } = renderHook(() => useHarness(MAX_RECIPE_PHOTOS - 1));

        act(() => {
            result.current.queue.enqueue([
                makeQueueFile({ fileName: 'huge.png', fileSize: MAX_RECIPE_PHOTO_UPLOAD_BYTES + 1 }),
            ]);
        });

        expect(result.current.queue.items[0]?.status).toBe('failed');
        expect(result.current.queue.remaining).toBe(0);

        let verdict: unknown;

        act(() => {
            verdict = result.current.queue.enqueue([makeQueueFile({ fileName: 'next.png' })]);
        });

        expect(verdict).toEqual({ status: 'overCap', remaining: 0 });
    });

    it('frees the slot again once a failed item is removed', () => {
        const { result } = renderHook(() => useHarness(MAX_RECIPE_PHOTOS - 1));

        act(() => {
            result.current.queue.enqueue([
                makeQueueFile({ fileName: 'huge.png', fileSize: MAX_RECIPE_PHOTO_UPLOAD_BYTES + 1 }),
            ]);
        });

        const failedId = result.current.queue.items[0]?.fileId ?? -1;

        act(() => result.current.queue.remove(failedId));

        expect(result.current.queue.remaining).toBe(1);
    });

    it('does NOT count an `ok` item — the confirmed count the caller passes already includes it', async () => {
        useCreatePhotoUploadUrlMock.mockReturnValue({
            mutateAsync: vi.fn().mockResolvedValue({ uploadUrl: 'https://s3/put', key: 'k' }),
        });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn().mockResolvedValue(undefined) });

        const { result } = renderHook(() => useHarness(MAX_RECIPE_PHOTOS - 1));

        act(() => {
            result.current.queue.enqueue([makeQueueFile({ fileName: 'lands.png' })]);
        });

        await waitFor(() => expect(result.current.queue.items[0]?.status).toBe('ok'));

        expect(result.current.queue.remaining).toBe(1);
    });
});

/**
 * THE `busy` VERDICT — a refusal to START, which is neither success nor failure.
 *
 * ⛔ WHY IT GETS ITS OWN HARNESS. Every other case here composes the REAL `useRecipePhotoUpload` on purpose,
 * but `busy` can only be produced by holding that hook's mutex, and the queue is its only caller and awaits
 * each verdict — so the state is unreachable through the real hook. A stubbed `upload` is the honest way to
 * cover an arm that exists as a defensive invariant. That the stub is a one-property object is itself the
 * point of narrowing the queue's dependency to `Pick<…, 'upload'>`.
 *
 * ⛔ THE MUTANT THIS KILLS: clearing `activeFileId` on `busy`. The reducer returns identical state for that
 * verdict, so clearing the id re-fires the drive effect, re-picks the same file and loops as fast as
 * promises resolve — a hot spin. Holding the id pauses the queue instead.
 *
 * ⚠️ CONSEQUENCE, recorded because it is a deliberate trade rather than an oversight: while paused, the item
 * renders `uploading` (that status is DERIVED from the active id) even though nothing is transmitting. The
 * alternative — clear the id so it reads `queued` — is what spins, so this asserts the three guarantees that
 * actually matter and not the label: the file is not lost, it is given no false verdict, and `upload` is not
 * re-driven. From the cook's side "in progress" is also the truer of the two labels, since the file is next
 * in line behind a live upload.
 */
describe('useRecipePhotoUploadQueue — a busy uploader', () => {
    it('⛔ leaves the file queued and stops driving, rather than marking it or spinning', async () => {
        const upload = vi.fn().mockResolvedValue({ status: 'busy' });
        const { result } = renderHook(() => useRecipePhotoUploadQueue({ upload }, 0, VALIDATION_MESSAGES, 'none'));

        await act(async () => {
            result.current.enqueue([
                {
                    blob: new Blob(['x'], { type: 'image/png' }),
                    fileName: 'a.png',
                    contentType: 'image/png',
                    fileSize: 5,
                },
            ]);
        });

        await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));

        // Give a spin every chance to show itself: many commits' worth of microtasks.
        for (let i = 0; i < 25; i += 1) {
            await act(async () => {
                await Promise.resolve();
            });
        }

        // The three guarantees that matter: the file is not LOST, it is not given a FALSE verdict, and the
        // queue does not spin.
        expect(upload).toHaveBeenCalledTimes(1);
        expect(result.current.items).toHaveLength(1);
        expect(result.current.items[0]?.status).not.toBe('ok');
        expect(result.current.items[0]?.status).not.toBe('failed');
    });
});

/**
 * The HOLD: a photo picked before the recipe exists on the server waits in the queue, and the queue starts it the
 * moment the recipe has an id (owner ruling U33: a photo behaves like every other field, so a new recipe's picker is
 * never withheld). The mutation lens: a drive that ignores the hold presigns against no recipe; a drive that does not
 * re-run when the hold lifts leaves the photo waiting forever, because nothing else changes when the id arrives.
 */
describe('useRecipePhotoUploadQueue — held until the recipe exists', () => {
    function useHeldHarness({ recipeId, hold }: { recipeId: string; hold: RecipePhotoQueueHold }) {
        const uploader = useRecipePhotoUpload(recipeId, UPLOAD_ERROR);

        return useRecipePhotoUploadQueue(uploader, 0, VALIDATION_MESSAGES, hold);
    }

    it('keeps picks queued while the recipe is unsaved, then uploads the earliest, once, against the new id', async () => {
        const presign = vi.fn().mockResolvedValue({ uploadUrl: 'https://s3.example.com/put', key: 'k1' });
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn().mockResolvedValue(undefined) });

        const { result, rerender } = renderHook(
            (props: { recipeId: string; hold: RecipePhotoQueueHold }) => useHeldHarness(props),
            { initialProps: { recipeId: '', hold: 'untilSaved' } },
        );

        act(() => {
            result.current.enqueue([makeQueueFile({ fileName: 'a.png' }), makeQueueFile({ fileName: 'b.png' })]);
        });

        // Held: nothing reaches the network, and both still take a slot.
        expect(presign).not.toHaveBeenCalled();
        expect(result.current.items.map((item) => item.status)).toEqual(['queued', 'queued']);
        expect(result.current.remaining).toBe(MAX_RECIPE_PHOTOS - 2);

        rerender({ recipeId: 'rec_new', hold: 'none' });

        await waitFor(() => expect(result.current.items.map((item) => item.status)).toEqual(['ok', 'ok']));
        expect(presign).toHaveBeenCalledTimes(2);
        expect(presign.mock.calls[0]?.[0]).toMatchObject({ id: 'rec_new', request: { fileName: 'a.png' } });
        expect(presign.mock.calls[1]?.[0]).toMatchObject({ id: 'rec_new', request: { fileName: 'b.png' } });
    });

    it('shows a pick as waiting while the draft is below its save floor, and it can still be removed', () => {
        const upload = vi.fn();
        const { result } = renderHook(() =>
            useRecipePhotoUploadQueue({ upload }, 0, VALIDATION_MESSAGES, 'untilDraftFloor'),
        );

        act(() => {
            result.current.enqueue([makeQueueFile({ fileName: 'a.png' })]);
        });

        expect(result.current.items[0]?.status).toBe('waiting');
        expect(result.current.items[0]?.retryable).toBe(false);
        expect(upload).not.toHaveBeenCalled();

        act(() => {
            result.current.remove(result.current.items[0]?.fileId ?? -1);
        });

        expect(result.current.items).toHaveLength(0);
    });

    it('still admits a rejected file straight to failed while held, so its reason shows before any save', () => {
        const upload = vi.fn();
        const { result } = renderHook(() =>
            useRecipePhotoUploadQueue({ upload }, 0, VALIDATION_MESSAGES, 'untilDraftFloor'),
        );

        act(() => {
            result.current.enqueue([makeQueueFile({ fileName: 'clip.gif', contentType: 'image/gif' })]);
        });

        expect(result.current.items[0]?.status).toBe('failed');
        expect(result.current.items[0]?.errorMessage).toBe(VALIDATION_MESSAGES.badType);
    });
});

describe('useRecipePhotoUploadQueue — a file that can never be a photo', () => {
    it('fails it with the file-type sentence, offers no retry, and runs no follow-up (Replace keeps the old photo)', async () => {
        useCreatePhotoUploadUrlMock.mockReturnValue({
            mutateAsync: vi.fn().mockResolvedValue({ uploadUrl: 'https://s3.example/put', key: 'k' }),
        });
        useConfirmPhotoUploadMock.mockReturnValue({
            mutateAsync: vi.fn().mockRejectedValue(new UnexpectedResponseError(422)),
        });
        const onUploaded = vi.fn();
        const { result } = renderHook(() => useHarness(1));

        act(() => {
            result.current.queue.enqueue([makeQueueFile({ onUploaded })]);
        });

        await waitFor(() => {
            expect(result.current.queue.items).toMatchObject([
                { status: 'failed', errorMessage: VALIDATION_MESSAGES.badType, retryable: false },
            ]);
        });
        expect(onUploaded).not.toHaveBeenCalled();
    });

    it.each([
        [
            'a file that can never be a photo',
            () => {
                useConfirmPhotoUploadMock.mockReturnValue({
                    mutateAsync: vi.fn().mockRejectedValueOnce(new UnexpectedResponseError(422)).mockResolvedValue({}),
                });
            },
            VALIDATION_MESSAGES.badType,
            false,
        ],
        [
            'a failure that a retry may fix',
            () => {
                useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn().mockResolvedValue({}) });
                fetchMock.mockResolvedValueOnce({ ok: false, status: 500 });
            },
            UPLOAD_ERROR,
            true,
        ],
    ])('marks only the failed file after %s', async (_what, arrange, errorMessage, retryable) => {
        useCreatePhotoUploadUrlMock.mockReturnValue({
            mutateAsync: vi.fn().mockResolvedValue({ uploadUrl: 'https://s3.example/put', key: 'k' }),
        });
        arrange();
        const { result } = renderHook(() => useHarness(0));

        act(() => {
            result.current.queue.enqueue([makeQueueFile({ fileName: 'a.png' }), makeQueueFile({ fileName: 'b.png' })]);
        });

        await waitFor(() => {
            expect(result.current.queue.items).toMatchObject([
                { fileName: 'a.png', status: 'failed', errorMessage, retryable },
                { fileName: 'b.png', status: 'ok' },
            ]);
        });
    });
});
