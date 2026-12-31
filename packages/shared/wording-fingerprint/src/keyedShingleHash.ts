/**
 * The keyed hash of one message: HMAC-SHA-256 under one key version, cut to its first 8 bytes and read big-endian as a
 * signed 64-bit integer. The bytes are permanent with the first stored fingerprint (ADR-0115).
 *
 * @pattern Adapter
 */
import { createHmac } from 'node:crypto';

import type { KeyedHasher } from './wordShingles.js';

/** One key of the keyring and its version. */
export interface VersionedKey {
    readonly keyVersion: number;
    readonly key: string;
}

/**
 * The hasher for one key. The version goes in with its key and comes out with its hash, so no caller can pair them
 * wrong.
 *
 * @param versionedKey - The version, and the key string, whose UTF-8 bytes are the HMAC key.
 * @returns The version and its hash.
 * @throws {RangeError} when the key is empty. Length and letters are not checked here.
 */
export function keyedShingleHash({ keyVersion, key }: VersionedKey): KeyedHasher {
    if (key === '') {
        throw new RangeError('The fingerprint key must not be empty.');
    }

    return {
        keyVersion,
        hash: (message) => createHmac('sha256', key).update(message, 'utf8').digest().readBigInt64BE(0),
    };
}
