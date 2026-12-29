/**
 * HMAC-SHA-256 of a run, cut to a signed 64-bit integer. Every expected value was computed outside this package:
 * `printf '%s' '<run>' | openssl dgst -sha256 -mac HMAC -macopt key:<key> -binary | head -c 8 | od -An -t d8 --endian=big`
 */
import { describe, expect, it } from 'vitest';

import { keyedShingleHash } from '../keyedShingleHash.js';

const KEY = 'k'.repeat(43);

describe('keyedShingleHash', () => {
    it('keeps the first 8 bytes, read big-endian as a signed integer', () => {
        const { hash } = keyedShingleHash({ keyVersion: 1, key: KEY });

        expect(hash('the pan')).toBe(-3875848689317903748n);
        expect(hash('pan and')).toBe(8719911763395191114n);
    });

    it('reads the key whole and with its letter case', () => {
        const { hash } = keyedShingleHash({ keyVersion: 1, key: 'Kk1'.repeat(23) });

        expect(hash('the pan')).toBe(-5914047775597312367n);
    });

    it('hashes the bytes of the run as they are, with no Unicode normalisation', () => {
        const { hash } = keyedShingleHash({ keyVersion: 1, key: KEY });

        expect(hash('cafe\u0301')).toBe(-1241683234248431025n);
        expect(hash('caf\u00e9')).toBe(4452408378160097471n);
    });

    it('reads the key as it is, with no trim', () => {
        const padded = keyedShingleHash({ keyVersion: 1, key: `${KEY} ` });

        expect(padded.hash('the pan')).toBe(5748045756747974955n);
    });

    it('gives the key version out with the hash of its key', () => {
        expect(keyedShingleHash({ keyVersion: 7, key: KEY }).keyVersion).toBe(7);
    });

    it('refuses an empty key', () => {
        expect(() => keyedShingleHash({ keyVersion: 1, key: '' })).toThrow(RangeError);
    });
});
