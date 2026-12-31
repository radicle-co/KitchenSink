/** How the archive reader reports a refusal by the store, over a stubbed client. */
import { inspect } from 'node:util';

import { describe, expect, it, vi } from 'vitest';

import { createS3VersionArchiveReader } from '../versionArchive.storage.js';

const { send } = vi.hoisted(() => ({ send: vi.fn() }));

vi.mock('@aws-sdk/client-s3', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@aws-sdk/client-s3')>();

    class StubbedS3Client {
        public readonly send = send;
    }

    return { ...actual, S3Client: StubbedS3Client };
});

const reader = createS3VersionArchiveReader({ bucket: 'versions', region: 'us-east-1', forcePathStyle: true });
const ADDRESS = 'recipes/owner-key/recipe-key/versions/1.json';
const refusal = Object.assign(new Error(`not allowed on ${ADDRESS}`), {
    name: 'AccessDenied',
    $metadata: { httpStatusCode: 403 },
});

describe('createS3VersionArchiveReader', () => {
    it.each<[string, () => void]>([
        ['the request', () => send.mockRejectedValue(refusal)],
        ['the body', () => send.mockResolvedValue({ Body: { transformToString: () => Promise.reject(refusal) } })],
    ])('throws a refusal of %s without the address or the text of S3', async (_where, refuse) => {
        refuse();

        const error: unknown = await reader.read(ADDRESS).then(
            () => undefined,
            (reason: unknown) => reason,
        );

        expect(error).toMatchObject({ message: 'S3 GetObject failed: AccessDenied (403)', status: 403 });
        expect(inspect(error)).not.toContain(ADDRESS);
        expect(error).not.toHaveProperty('cause');
    });

    it('answers nothing for an address that holds no object', async () => {
        send.mockRejectedValue(Object.assign(new Error('no key'), { name: 'NoSuchKey' }));

        await expect(reader.read(ADDRESS)).resolves.toBeUndefined();
    });
});
