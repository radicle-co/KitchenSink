/**
 * The private address of an upload: how long it works, and that the stated end is the one that was signed.
 *
 * A real S3 client signs, over credentials that the test gives, so the end is read back from the address itself.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createS3PhotoStorage } from '../photos.storage.js';

const { signIn } = vi.hoisted(() => ({
    signIn: { expiration: undefined as Date | undefined, renewed: undefined as Date | undefined },
}));

vi.mock('@aws-sdk/client-s3', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@aws-sdk/client-s3')>();

    class SignedInS3Client extends actual.S3Client {
        public constructor(config: ConstructorParameters<typeof actual.S3Client>[0]) {
            // `memoized`, as the SDK's own chain is: the client passes each call through, with its options.
            const provider = (options?: { forceRefresh?: boolean }) => {
                if (options?.forceRefresh === true) {
                    signIn.expiration = signIn.renewed;
                }

                return Promise.resolve({
                    accessKeyId: 'test',
                    secretAccessKey: 'test',
                    ...(signIn.expiration === undefined ? {} : { expiration: signIn.expiration }),
                });
            };

            super({ ...config, credentials: Object.assign(provider, { memoized: true }) });
        }
    }

    return { ...actual, S3Client: SignedInS3Client };
});

/** A moment with a part of a second on it. */
const NOW = new Date('2026-12-28T10:00:00.750Z');

/** When a signed address stops working, read from the address. */
function signedEnd(url: string): string {
    const query = new URL(url).searchParams;
    const at = query.get('X-Amz-Date') ?? '';
    const start = Date.parse(
        `${at.slice(0, 4)}-${at.slice(4, 6)}-${at.slice(6, 8)}T${at.slice(9, 11)}:${at.slice(11, 13)}:${at.slice(13, 15)}Z`,
    );

    return new Date(start + Number(query.get('X-Amz-Expires')) * 1000).toISOString();
}

/** A new adapter, so each row reads its own sign-in. */
function download(key: string) {
    return createS3PhotoStorage({
        bucket: 'photos',
        region: 'us-east-1',
        forcePathStyle: false,
        presignExpirySeconds: 60,
    }).presignDownload(key);
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
});

afterEach(() => {
    signIn.renewed = undefined;
    vi.useRealTimers();
});

describe('presignDownload', () => {
    it.each([
        ['no end is given for the sign-in', undefined, '2026-12-28T11:00:00.000Z'],
        ['the sign-in outlives the hour', new Date('2026-12-28T16:00:00.000Z'), '2026-12-28T11:00:00.000Z'],
        ['the sign-in ends first', new Date('2026-12-28T10:20:30.900Z'), '2026-12-28T10:20:30.000Z'],
    ])('states the end that it signed when %s', async (_what, expiration, end) => {
        signIn.expiration = expiration;

        const { url, expiresAt } = await download('recipes/a/photo-1');

        expect(expiresAt).toBe(end);
        expect(signedEnd(url)).toBe(end);
        expect(new URL(url).pathname).toBe('/recipes/a/photo-1');
    });

    it('renews a sign-in that has less than five minutes left, and states the new end', async () => {
        signIn.expiration = new Date('2026-12-28T10:04:50.000Z');
        signIn.renewed = new Date('2026-12-28T10:30:00.000Z');

        const { url, expiresAt } = await download('recipes/a/photo-1');

        expect(expiresAt).toBe('2026-12-28T10:30:00.000Z');
        expect(signedEnd(url)).toBe('2026-12-28T10:30:00.000Z');
    });

    it('gives no address when the renewed sign-in has no time left', async () => {
        signIn.expiration = new Date('2026-12-28T09:59:00.000Z');
        signIn.renewed = signIn.expiration;

        await expect(download('recipes/a/photo-1')).rejects.toThrow('ended');
    });

    it('gives no address when the renewed sign-in ends inside the current second', async () => {
        signIn.expiration = new Date('2026-12-28T10:00:00.500Z');
        signIn.renewed = signIn.expiration;

        await expect(download('recipes/a/photo-1')).rejects.toThrow('No private address');
    });

    it('does not renew a sign-in that has exactly five minutes left', async () => {
        signIn.expiration = new Date('2026-12-28T10:05:00.750Z');
        signIn.renewed = new Date('2026-12-28T10:30:00.000Z');

        const { expiresAt } = await download('recipes/a/photo-1');

        // A renewal gives the later end, so the stated end shows that there was none.
        expect(expiresAt).toBe('2026-12-28T10:05:00.000Z');
    });
});
