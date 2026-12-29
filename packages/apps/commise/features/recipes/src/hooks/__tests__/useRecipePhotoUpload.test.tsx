/**
 * Tests for {@link useRecipePhotoUpload} — the shared photo-upload orchestration hook (CP-6/P3, B24).
 * Pins the exact behavior the two uploader leaves must now get for free: (1) single-flight — a concurrent
 * second `upload()` call while the first is in flight is a no-op, so the presign mutation fires exactly
 * once (the B24 fix); (2) the happy path runs presign → PUT → confirm in order; (3) a failed PUT surfaces
 * the caller-supplied localized error and clears `uploading`; (4) unmounting mid-flight aborts the PUT's
 * `AbortController` and a late resolution never writes state into the unmounted hook instance.
 *
 * `useCreatePhotoUploadUrl`/`useConfirmPhotoUpload` are mocked (their own behavior — including
 * `useConfirmPhotoUpload`'s cache invalidation — is covered by the recipe-service-client's own tests); the
 * global `fetch` is stubbed per test.
 */
import { RecipeServiceClient } from '@kitchensink/recipe-service-client';
import { act, renderHook } from '@testing-library/react';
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

import { PHOTO_PUT_DEADLINE_MS, useRecipePhotoUpload } from '../useRecipePhotoUpload.js';
import type { RecipePhotoUploadFile } from '../useRecipePhotoUpload.js';

const UPLOAD_ERROR = 'We couldn’t upload that photo.';
const RECIPE_ID = 'rec_1';

/** A minimal, complete upload input. */
function makeFile(overrides: Partial<RecipePhotoUploadFile> = {}): RecipePhotoUploadFile {
    return {
        blob: new Blob(['bytes'], { type: 'image/png' }),
        fileName: 'dinner.png',
        contentType: 'image/png',
        fileSize: 5,
        ...overrides,
    };
}

/** Build a controllable `mutateAsync` double, exposing `resolve`/`reject` to settle it later. */
function deferredMutateAsync<T>(): {
    mutateAsync: ReturnType<typeof vi.fn>;
    resolve: (value: T) => void;
    reject: (error: unknown) => void;
} {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    const mutateAsync = vi.fn().mockReturnValue(promise);

    return { mutateAsync, resolve, reject };
}

const fetchMock = vi.fn();

beforeEach(() => {
    useCreatePhotoUploadUrlMock.mockReset();
    useConfirmPhotoUploadMock.mockReset();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('useRecipePhotoUpload — single-flight (B24)', () => {
    it('invokes the presign mutation exactly once when a second upload is called while the first is in flight', async () => {
        const presign = deferredMutateAsync<{ uploadUrl: string; key: string }>();
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign.mutateAsync });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn() });

        const { result } = renderHook(() => useRecipePhotoUpload(RECIPE_ID, UPLOAD_ERROR));

        act(() => {
            void result.current.upload(makeFile());
        });
        act(() => {
            // A second concurrent call while the first is still awaiting presign — must be a no-op.
            void result.current.upload(makeFile());
        });

        expect(presign.mutateAsync).toHaveBeenCalledTimes(1);
        expect(result.current.uploading).toBe(true);

        // Settle the first call so the test doesn't leave a dangling unresolved promise.
        presign.resolve({ uploadUrl: 'https://s3.example.com/put', key: 'k' });
        fetchMock.mockResolvedValue({ ok: true, status: 200 });
        await act(async () => {
            await Promise.resolve();
            await Promise.resolve();
        });
    });
});

describe('useRecipePhotoUpload — happy path', () => {
    it('runs presign → PUT → confirm in order with the right args', async () => {
        const presign = vi.fn().mockResolvedValue({ uploadUrl: 'https://s3.example.com/put', key: 'k1' });
        const confirm = vi.fn().mockResolvedValue(undefined);
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: confirm });
        fetchMock.mockResolvedValue({ ok: true, status: 200 });

        const { result } = renderHook(() => useRecipePhotoUpload(RECIPE_ID, UPLOAD_ERROR));
        const file = makeFile();

        await act(async () => {
            await result.current.upload(file);
        });

        expect(presign).toHaveBeenCalledWith({
            id: RECIPE_ID,
            request: { fileName: 'dinner.png', contentType: 'image/png', fileSize: 5 },
        });
        expect(fetchMock).toHaveBeenCalledWith(
            'https://s3.example.com/put',
            expect.objectContaining({ method: 'PUT', body: file.blob, headers: { 'Content-Type': 'image/png' } }),
        );
        expect(confirm).toHaveBeenCalledWith({ id: RECIPE_ID, request: { key: 'k1', contentType: 'image/png' } });
        expect(presign.mock.invocationCallOrder[0]).toBeLessThan(fetchMock.mock.invocationCallOrder[0]);
        expect(fetchMock.mock.invocationCallOrder[0]).toBeLessThan(confirm.mock.invocationCallOrder[0]);
        expect(result.current.uploading).toBe(false);
        expect(result.current.errorMessage).toBeUndefined();
    });
});

describe('useRecipePhotoUpload — error path', () => {
    it('sets the caller-supplied error message and clears uploading when the PUT fails', async () => {
        const presign = vi.fn().mockResolvedValue({ uploadUrl: 'https://s3.example.com/put', key: 'k1' });
        const confirm = vi.fn();
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: confirm });
        fetchMock.mockResolvedValue({ ok: false, status: 500 });

        const { result } = renderHook(() => useRecipePhotoUpload(RECIPE_ID, UPLOAD_ERROR));

        await act(async () => {
            await result.current.upload(makeFile());
        });

        expect(result.current.errorMessage).toBe(UPLOAD_ERROR);
        expect(result.current.uploading).toBe(false);
        expect(confirm).not.toHaveBeenCalled();
    });

    it('clears a previous error at the start of a new attempt', async () => {
        const presign = vi.fn().mockResolvedValue({ uploadUrl: 'https://s3.example.com/put', key: 'k1' });
        const confirm = vi.fn().mockResolvedValue(undefined);
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: confirm });
        fetchMock.mockResolvedValueOnce({ ok: false, status: 500 }).mockResolvedValueOnce({ ok: true, status: 200 });

        const { result } = renderHook(() => useRecipePhotoUpload(RECIPE_ID, UPLOAD_ERROR));

        await act(async () => {
            await result.current.upload(makeFile());
        });
        expect(result.current.errorMessage).toBe(UPLOAD_ERROR);

        await act(async () => {
            await result.current.upload(makeFile());
        });
        expect(result.current.errorMessage).toBeUndefined();
    });
});

describe('useRecipePhotoUpload — abort-on-unmount', () => {
    it('aborts the in-flight AbortController on unmount and a late resolution writes no state', async () => {
        const abortSpy = vi.spyOn(AbortController.prototype, 'abort');
        const presign = deferredMutateAsync<{ uploadUrl: string; key: string }>();
        const confirm = vi.fn().mockResolvedValue(undefined);
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign.mutateAsync });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: confirm });
        fetchMock.mockResolvedValue({ ok: true, status: 200 });
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

        const { result, unmount } = renderHook(() => useRecipePhotoUpload(RECIPE_ID, UPLOAD_ERROR));

        act(() => {
            void result.current.upload(makeFile());
        });
        expect(result.current.uploading).toBe(true);
        const frozenSnapshot = result.current;

        act(() => {
            unmount();
        });

        expect(abortSpy).toHaveBeenCalledTimes(1);

        // Resolve the presign the hook was awaiting when it was unmounted, letting the PUT + confirm run
        // to completion; the hook's post-await setState calls must be skipped, not throw, and not warn.
        await act(async () => {
            presign.resolve({ uploadUrl: 'https://s3.example.com/put', key: 'k1' });
            await Promise.resolve();
            await Promise.resolve();
            await Promise.resolve();
        });

        expect(confirm).toHaveBeenCalledTimes(1);
        expect(errorSpy).not.toHaveBeenCalled();
        // `result.current` is frozen at the last pre-unmount render; the guarded post-unmount continuation
        // never produced a further render to observe, which is itself the point of the mounted-flag guard.
        expect(result.current).toBe(frozenSnapshot);

        errorSpy.mockRestore();
    });
});

/**
 * `upload` RESOLVES A VERDICT, which is what lets the queue stop inferring one.
 *
 * ⛔ WHY THIS EXISTS. A queue reading the per-file outcome off a FLAG EDGE — watching `uploader.uploading`
 * fall, then consulting `uploader.errorMessage` — breaks when status propagates asynchronously (as in a
 * react-query mutation), marking a photo `ok` that never uploaded. A resolved value cannot have an edge.
 *
 * ⛔ THREE ARMS, AND `busy` IS NOT DEAD CODE. The single-flight no-op must resolve to neither `ok` (that is
 * the original defect class — a photo reported uploaded that never was) nor `failed` (which would mark a
 * perfectly good file failed). A refusal to START is ABSENCE, not dissent — ADR-0026 §3's `single-engine`
 * ≠ `differ`, one layer over.
 */
describe('useRecipePhotoUpload — the resolved outcome', () => {
    it('resolves ok when the sequence completes', async () => {
        const presign = vi.fn().mockResolvedValue({ uploadUrl: 'https://s3.example.com/put', key: 'k1' });
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn().mockResolvedValue(undefined) });
        fetchMock.mockResolvedValue({ ok: true, status: 200 });

        const { result } = renderHook(() => useRecipePhotoUpload(RECIPE_ID, UPLOAD_ERROR));

        let outcome: unknown;
        await act(async () => {
            outcome = await result.current.upload(makeFile());
        });

        expect(outcome).toEqual({ status: 'ok' });
    });

    it('resolves failed WITH the caller-supplied copy, so the caller need not read state back', async () => {
        useCreatePhotoUploadUrlMock.mockReturnValue({
            mutateAsync: vi.fn().mockResolvedValue({ uploadUrl: 'https://s3.example.com/put', key: 'k1' }),
        });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn() });
        fetchMock.mockResolvedValue({ ok: false, status: 500 });

        const { result } = renderHook(() => useRecipePhotoUpload(RECIPE_ID, UPLOAD_ERROR));

        let outcome: unknown;
        await act(async () => {
            outcome = await result.current.upload(makeFile());
        });

        expect(outcome).toEqual({ status: 'failed', errorMessage: UPLOAD_ERROR });
    });

    it('⛔ resolves busy — never ok, never failed — when an upload is already in flight', async () => {
        const presign = deferredMutateAsync<{ uploadUrl: string; key: string }>();
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: presign.mutateAsync });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn().mockResolvedValue(undefined) });
        fetchMock.mockResolvedValue({ ok: true, status: 200 });

        const { result } = renderHook(() => useRecipePhotoUpload(RECIPE_ID, UPLOAD_ERROR));

        let first: Promise<unknown> = Promise.resolve();
        act(() => {
            first = result.current.upload(makeFile());
        });

        let second: unknown;
        await act(async () => {
            second = await result.current.upload(makeFile());
        });

        expect(second).toEqual({ status: 'busy' });
        expect(presign.mutateAsync).toHaveBeenCalledTimes(1);

        presign.resolve({ uploadUrl: 'https://s3.example.com/put', key: 'k1' });
        await act(async () => {
            await first;
        });
    });
});

/**
 * The PUT's deadline. A stuck upload used to hold its tile at "Uploading…" for ever, and an editor that waits for its
 * photos before leaving would then wait for ever too. The mutation lens: without the timer the PUT never aborts, the
 * verdict never arrives, and the single-flight guard is never released.
 */
describe('useRecipePhotoUpload — the PUT deadline', () => {
    it(`fails a PUT still running at ${PHOTO_PUT_DEADLINE_MS} ms, and frees the uploader for the next file`, async () => {
        vi.useFakeTimers();

        try {
            useCreatePhotoUploadUrlMock.mockReturnValue({
                mutateAsync: vi.fn().mockResolvedValue({ uploadUrl: 'https://s3.example.com/put', key: 'k1' }),
            });
            useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn().mockResolvedValue(undefined) });
            // A PUT that never answers on its own: it ends only when its signal aborts, as `fetch` does.
            fetchMock.mockImplementation(
                (_url: string, init: { signal: AbortSignal }) =>
                    new Promise((_resolve, reject) => {
                        init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
                    }),
            );

            const { result } = renderHook(() => useRecipePhotoUpload(RECIPE_ID, UPLOAD_ERROR));
            let outcome: Promise<unknown> = Promise.resolve();

            act(() => {
                outcome = result.current.upload(makeFile());
            });

            await act(async () => {
                await vi.advanceTimersByTimeAsync(PHOTO_PUT_DEADLINE_MS - 1);
            });
            expect(result.current.uploading).toBe(true);

            await act(async () => {
                await vi.advanceTimersByTimeAsync(1);
            });

            await expect(outcome).resolves.toEqual({ status: 'failed', errorMessage: UPLOAD_ERROR });
            expect(result.current.uploading).toBe(false);

            fetchMock.mockResolvedValue({ ok: true, status: 200 });
            let next: unknown;
            await act(async () => {
                next = await result.current.upload(makeFile());
            });
            expect(next).toEqual({ status: 'ok' });
        } finally {
            vi.useRealTimers();
        }
    });
});

/** The error that the real client throws when the last step is answered with `status`. */
async function lastStepError(status: number): Promise<unknown> {
    const client = new RecipeServiceClient({
        baseUrl: 'https://api.example.com',
        fetch: () =>
            Promise.resolve(
                new Response(JSON.stringify({ code: 'ANY', message: 'no' }), {
                    status,
                    headers: { 'content-type': 'application/json' },
                }),
            ),
    });

    return client
        .confirmPhotoUpload(RECIPE_ID, { key: 'k', contentType: 'image/png' })
        .catch((error: unknown) => error);
}

describe('useRecipePhotoUpload — a file that can never be a photo', () => {
    it.each([
        [422, { status: 'unsupported' }],
        [500, { status: 'failed', errorMessage: UPLOAD_ERROR }],
    ])('answers a %i from the last step as %o', async (status, outcome) => {
        const error = await lastStepError(status);
        useCreatePhotoUploadUrlMock.mockReturnValue({
            mutateAsync: vi.fn().mockResolvedValue({ uploadUrl: 'https://s3.example/put', key: 'k' }),
        });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn().mockRejectedValue(error) });
        fetchMock.mockResolvedValue({ ok: true, status: 200 });
        const { result } = renderHook(() => useRecipePhotoUpload(RECIPE_ID, UPLOAD_ERROR));

        await expect(act(() => result.current.upload(makeFile()))).resolves.toEqual(outcome);
    });

    it('keeps a 422 from an earlier step a failure that a retry may fix', async () => {
        const error = await lastStepError(422);
        useCreatePhotoUploadUrlMock.mockReturnValue({ mutateAsync: vi.fn().mockRejectedValue(error) });
        useConfirmPhotoUploadMock.mockReturnValue({ mutateAsync: vi.fn() });
        const { result } = renderHook(() => useRecipePhotoUpload(RECIPE_ID, UPLOAD_ERROR));

        await expect(act(() => result.current.upload(makeFile()))).resolves.toEqual({
            status: 'failed',
            errorMessage: UPLOAD_ERROR,
        });
    });
});
