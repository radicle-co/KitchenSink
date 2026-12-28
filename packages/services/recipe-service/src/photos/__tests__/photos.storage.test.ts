/**
 * How the S3 adapter reads the store's faults, over a stubbed client: "nothing is stored there" is an answer, and
 * every other fault is thrown.
 */
import { NoSuchKey, NotFound, S3ServiceException } from '@aws-sdk/client-s3';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createS3PhotoStorage } from '../photos.storage.js';

const { send } = vi.hoisted(() => ({ send: vi.fn() }));

vi.mock('@aws-sdk/client-s3', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@aws-sdk/client-s3')>();

    class StubbedS3Client {
        public readonly send = send;
    }

    return { ...actual, S3Client: StubbedS3Client };
});

const storage = createS3PhotoStorage({
    bucket: 'photos',
    region: 'us-east-1',
    forcePathStyle: true,
    presignExpirySeconds: 60,
});
const signal = new AbortController().signal;
const FAULT = { $metadata: {}, message: 'fault' };

/** An S3 fault of the given name. */
function s3Fault(name: string): S3ServiceException {
    return new S3ServiceException({ ...FAULT, name, $fault: 'client' });
}

beforeEach(() => {
    send.mockReset();
});

describe('readAtMost', () => {
    it('asks for the first bytes only, and answers them', async () => {
        send.mockResolvedValue({ Body: { transformToByteArray: () => Promise.resolve(new Uint8Array([1, 2])) } });

        await expect(storage.readAtMost('k', 100, signal)).resolves.toEqual(new Uint8Array([1, 2]));
        expect(send.mock.calls[0]?.[0]).toMatchObject({ input: { Bucket: 'photos', Key: 'k', Range: 'bytes=0-99' } });
        expect(send.mock.calls[0]?.[1]).toEqual({ abortSignal: signal });
    });

    it('answers nothing for a name that holds no object', async () => {
        send.mockRejectedValue(new NoSuchKey(FAULT));

        await expect(storage.readAtMost('k', 100, signal)).resolves.toBeUndefined();
    });

    it('answers no bytes for an empty object', async () => {
        send.mockRejectedValue(s3Fault('InvalidRange'));

        await expect(storage.readAtMost('k', 100, signal)).resolves.toEqual(new Uint8Array());
    });

    it('throws any other fault', async () => {
        const fault = s3Fault('AccessDenied');
        send.mockRejectedValue(fault);

        await expect(storage.readAtMost('k', 100, signal)).rejects.toBe(fault);
    });

    it('throws a fault from the middle of the body', async () => {
        const fault = new Error('socket hang up');
        send.mockResolvedValue({ Body: { transformToByteArray: () => Promise.reject(fault) } });

        await expect(storage.readAtMost('k', 100, signal)).rejects.toBe(fault);
    });
});

describe('exists', () => {
    it('says whether the name holds an object', async () => {
        send.mockResolvedValueOnce({}).mockRejectedValueOnce(new NotFound(FAULT));

        await expect(storage.exists('k', signal)).resolves.toBe(true);
        await expect(storage.exists('k', signal)).resolves.toBe(false);
    });

    it('throws any other fault', async () => {
        const fault = s3Fault('AccessDenied');
        send.mockRejectedValue(fault);

        await expect(storage.exists('k', signal)).rejects.toBe(fault);
    });
});

describe('the time limit of a request', () => {
    it.each<[string, () => Promise<unknown>]>([
        [
            'putObject',
            () => storage.putObject({ s3Key: 'k', body: new Uint8Array(), contentType: 'image/jpeg' }, signal),
        ],
        ['exists', () => storage.exists('k', signal)],
        ['deleteObject', () => storage.deleteObject('k', signal)],
    ])('%s hands the signal to the store client', async (_name, call) => {
        send.mockResolvedValue({});

        await call();

        expect(send.mock.calls[0]?.[1]).toEqual({ abortSignal: signal });
    });
});
