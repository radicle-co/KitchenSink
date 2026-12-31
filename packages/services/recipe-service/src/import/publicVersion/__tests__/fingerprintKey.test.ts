import { LRUCache } from 'lru-cache';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isFingerprintKeyError } from '@kitchensink/wording-fingerprint/keyring';

import { FingerprintKeys, type SecretTextReader } from '../fingerprintKey.js';

const FIRST = 'a'.repeat(43);
const SECOND = 'b'.repeat(43);
const FIVE_MINUTES = 5 * 60_000;

const keyring = (entries: Record<string, string>): string => JSON.stringify(entries);

/** A reader that answers each call with the next scripted text or fault, then repeats the last. */
function readerOf(...answers: (string | Error)[]) {
    const read = vi.fn<SecretTextReader['read']>();

    for (const answer of answers) {
        read.mockImplementationOnce(async () => {
            if (answer instanceof Error) {
                throw answer;
            }

            return answer;
        });
    }

    return { read };
}

/**
 * The cache reads the clock it captured when it was loaded, which is not the test's global, and forgets its reading on
 * a timer, so both move together.
 */
const cacheClock = new LRUCache<string, string>({ max: 1 }).perf;
let now = 1;

function pass(milliseconds: number): void {
    now += milliseconds;
    vi.advanceTimersByTime(milliseconds);
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(cacheClock, 'now').mockImplementation(() => now);
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('FingerprintKeys', () => {
    it('gives the asked version and the newest from one read', async () => {
        const reader = readerOf(keyring({ 1: FIRST, 2: SECOND }));
        const keys = new FingerprintKeys(reader);

        await expect(keys.ofVersion(1)).resolves.toEqual({ keyVersion: 1, key: FIRST });
        await expect(keys.newest()).resolves.toEqual({ keyVersion: 2, key: SECOND });
        expect(reader.read).toHaveBeenCalledTimes(1);
    });

    it('keeps the text for five minutes and then reads again', async () => {
        const reader = readerOf(keyring({ 1: FIRST }), keyring({ 1: FIRST, 2: SECOND }));
        const keys = new FingerprintKeys(reader);

        await keys.newest();
        pass(FIVE_MINUTES);
        await expect(keys.newest()).resolves.toMatchObject({ keyVersion: 1 });
        expect(reader.read).toHaveBeenCalledTimes(1);

        pass(1);
        await expect(keys.newest()).resolves.toMatchObject({ keyVersion: 2 });
        expect(reader.read).toHaveBeenCalledTimes(2);
    });

    it('makes one call for two readers at once', async () => {
        const reader = readerOf(keyring({ 1: FIRST }));
        const keys = new FingerprintKeys(reader);

        await Promise.all([keys.ofVersion(1), keys.newest()]);

        expect(reader.read).toHaveBeenCalledTimes(1);
    });

    it('does not keep a read that failed', async () => {
        const reader = readerOf(new Error('down'), keyring({ 1: FIRST }));
        const keys = new FingerprintKeys(reader);

        await expect(keys.ofVersion(1)).rejects.toThrow('down');
        await expect(keys.ofVersion(1)).resolves.toMatchObject({ key: FIRST });
    });

    it('does not answer with the old text when the read after five minutes fails', async () => {
        const reader = readerOf(keyring({ 1: FIRST }), new Error('down'));
        const keys = new FingerprintKeys(reader);

        await keys.ofVersion(1);
        pass(FIVE_MINUTES + 1);

        await expect(keys.ofVersion(1)).rejects.toThrow('down');
    });

    it('asks for a missing version again after the five minutes and not before', async () => {
        const reader = readerOf(keyring({ 1: FIRST }), keyring({ 1: FIRST, 2: SECOND }));
        const keys = new FingerprintKeys(reader);
        const missing = async (): Promise<unknown> => keys.ofVersion(2).catch((error: unknown) => error);

        const first = await missing();
        const second = await missing();

        expect(isFingerprintKeyError(first) && first.reason).toBe('versionMissing');
        expect(isFingerprintKeyError(second) && second.reason).toBe('versionMissing');
        expect(reader.read).toHaveBeenCalledTimes(1);

        pass(FIVE_MINUTES + 1);
        await expect(keys.ofVersion(2)).resolves.toEqual({ keyVersion: 2, key: SECOND });
    });
});
