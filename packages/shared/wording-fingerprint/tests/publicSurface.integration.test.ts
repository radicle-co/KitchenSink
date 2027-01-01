// @vitest-environment node
/**
 * The subpaths through the package name, so a wrong entry in the `exports` map fails here while the
 * relative-import unit tests stay green.
 */
import { comparisonForm, comparisonWords } from '@kitchensink/wording-fingerprint/comparison-words';
import { goldenMismatches } from '@kitchensink/wording-fingerprint/golden-set';
import { keyedShingleHash } from '@kitchensink/wording-fingerprint/keyed-shingle-hash';
import { newestKeyOf } from '@kitchensink/wording-fingerprint/keyring';
import { mixedScriptWords } from '@kitchensink/wording-fingerprint/script-mix';
import { isStandInSign } from '@kitchensink/wording-fingerprint/stand-ins';
import { UNICODE_VERSION } from '@kitchensink/wording-fingerprint/unicode-version';
import { containment, fingerprint, stepsText, titleHash } from '@kitchensink/wording-fingerprint/word-shingles';
import { describe, expect, it } from 'vitest';

describe('the public surface of @kitchensink/wording-fingerprint', () => {
    it('gives the comparison words and form of a text with a look-alike letter', () => {
        expect(comparisonWords('\u0412ake the pan')).toEqual(['bake', 'the', 'pan']);
        expect(comparisonForm('\u0412ake the pan')).toBe('bake the pan');
    });

    it('flags a word that mixes scripts', () => {
        expect(mixedScriptWords('Th\u0435 pan')).toEqual(['Th\u0435']);
    });

    it('knows a sign that looks like a letter', () => {
        expect(isStandInSign(0x7c)).toBe(true);
    });

    /**
     * Real words and a real HMAC. Each value was computed outside this package:
     * `printf '%s' '<run>' | openssl dgst -sha256 -mac HMAC -macopt key:<the letter k, 43 times> -binary | head -c 8 | od -An -t d8 --endian=big`
     */
    it('fingerprints steps and hashes a title under a key', () => {
        const hasher = keyedShingleHash({ keyVersion: 1, key: 'k'.repeat(43) });
        const source = fingerprint(stepsText(['Heat the pan,', 'add the butter.']), 5, hasher);

        expect(source.hashes).toEqual(new Set([-242874792579891283n, -2102396391838921496n]));
        expect(containment(fingerprint('HEAT the pan add the', 5, hasher), source)).toBe(1);
        expect(titleHash('Tomato Soup!', hasher)).toBe(-3736219625811738564n);
    });

    it('names the Unicode version of its tables', () => {
        expect(UNICODE_VERSION).toBe('17.0.0');
    });

    it('reads the newest key of a keyring', () => {
        expect(newestKeyOf(JSON.stringify({ 1: 'k'.repeat(43) }))).toEqual({ keyVersion: 1, key: 'k'.repeat(43) });
    });

    it('finds no golden mismatch', () => {
        expect(goldenMismatches()).toEqual([]);
    });
});
