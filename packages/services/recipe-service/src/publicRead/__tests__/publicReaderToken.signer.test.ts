/**
 * The public-reader signer (003A, T025): each call makes a fresh token under the stored key, naming its `kid`, and a
 * stored value that is not a usable key gives no token and never appears in a log or an error.
 */
import { generateKeyPairSync } from 'node:crypto';

import { Logger } from '@nestjs/common';
import { calculateJwkThumbprint, importJWK, jwtVerify } from 'jose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makePublicReaderTokenVector } from '@kitchensink/recipe-core/testing/public-reader-token';

import { PublicReaderTokenSigner } from '../publicReaderToken.signer.js';

/** A stored secret value, as the provisioner writes it, with its public JWK. */
async function makeStoredKey(): Promise<{ stored: string; publicJwk: object; kid: string }> {
    const { x = '', d = '' } = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' });
    const kid = await calculateJwkThumbprint({ kty: 'OKP', crv: 'Ed25519', x });

    return {
        stored: JSON.stringify({ kty: 'OKP', crv: 'Ed25519', x, d, alg: 'EdDSA', kid }),
        publicJwk: { kty: 'OKP', crv: 'Ed25519', x },
        kid,
    };
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-02T03:04:05.678Z'));
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('PublicReaderTokenSigner', () => {
    it('signs a token with the key id in the header and the contract claims, issued now for 60 seconds', async () => {
        const { stored, publicJwk, kid } = await makeStoredKey();

        const signer = new PublicReaderTokenSigner(stored);
        const token = await signer.sign();

        expect(signer.isUsable).toBe(true);

        const { payload, protectedHeader } = await jwtVerify(token ?? '', await importJWK(publicJwk, 'EdDSA'));
        const issuedAt = Math.floor(Date.parse('2026-01-02T03:04:05.678Z') / 1_000);

        expect(protectedHeader).toStrictEqual({ alg: 'EdDSA', kid });
        expect(payload).toStrictEqual({
            iss: 'urn:commise:recipe-service:public-reader',
            aud: 'urn:commise:food-service:public-read',
            sub: 'svc_public-reader',
            iat: issuedAt,
            exp: issuedAt + 60,
        });
    });

    // The other half stands in food-service's `publicRead.integration.test.ts`, which accepts this same token.
    it('makes exactly the known token from the known key', async () => {
        const { storedKey, issuedAtSeconds, token } = makePublicReaderTokenVector();
        vi.setSystemTime(new Date(issuedAtSeconds * 1_000));

        await expect(new PublicReaderTokenSigner(storedKey).sign()).resolves.toBe(token);
    });

    it('makes a new token for each call', async () => {
        const { stored } = await makeStoredKey();
        const signer = new PublicReaderTokenSigner(stored);

        const first = await signer.sign();
        vi.setSystemTime(new Date('2026-01-02T03:04:06.000Z'));

        await expect(signer.sign()).resolves.not.toBe(first);
    });

    it('makes no token and logs nothing when no value is stored', async () => {
        const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        const signer = new PublicReaderTokenSigner(undefined);

        expect(signer.isUsable).toBe(false);
        await expect(signer.sign()).resolves.toBeUndefined();
        expect(logged).not.toHaveBeenCalled();
    });

    it.each([
        ['an empty value', ''],
        ['text that is not JSON', 'secretpart'],
        ['a key without its private part', '{"kty":"OKP","crv":"Ed25519","x":"abc","alg":"EdDSA","kid":"k"}'],
        [
            'a key that does not import',
            '{"kty":"OKP","crv":"Ed25519","x":"a","d":"secretpart","alg":"EdDSA","kid":"k"}',
        ],
    ])('makes no token from %s, and logs one line with nothing of the value', async (_label, stored) => {
        const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        const signer = new PublicReaderTokenSigner(stored);

        expect(signer.isUsable).toBe(false);
        await expect(signer.sign()).resolves.toBeUndefined();
        expect(logged.mock.calls).toStrictEqual([['the public-reader signing key is not usable']]);
    });
});
