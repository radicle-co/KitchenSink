/**
 * The public-reader signing key: an Ed25519 private JWK whose `kid` is its RFC 7638 thumbprint, published as the
 * public JWK that food-service's key set holds (specs/003A-signed-out-reading/contracts/publicReaderToken.md).
 *
 * ⛔ The published JWK is built from the named public members and never by copying the private one, because CDK's
 * provider framework logs the whole answer. Each parse error is dropped without a name, because it can quote a part
 * of the key.
 *
 * @pattern Strategy — one kind of signing key
 * @module
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';

import { calculateJwkThumbprint } from 'jose';

import { PUBLIC_READER_TOKEN_ALG, publicReaderPrivateJwkSchema } from '@kitchensink/recipe-core/public-reader-key';

import type { SigningKeyKind } from '../remoteSearchSigningKey/signingKeyProvisioner.js';

/** The attribute the stack reads: one entry of the JWK Set, as JSON text. */
type Ed25519KeyData = { readonly PublicJwk: string };

/**
 * The data a key publishes. Pure.
 *
 * @param x - The public part.
 * @param kid - Its thumbprint.
 * @returns The public JWK as text.
 */
function dataOf(x: string, kid: string): Ed25519KeyData {
    return {
        PublicJwk: JSON.stringify({ kty: 'OKP', crv: 'Ed25519', x, kid, alg: PUBLIC_READER_TOKEN_ALG, use: 'sig' }),
    };
}

/**
 * The stored value as a JSON object, or `undefined` when it is none. Pure.
 *
 * @param stored - The secret's value.
 * @returns The object.
 */
function jsonObjectOf(stored: string): object | undefined {
    try {
        const parsed: unknown = JSON.parse(stored);

        return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed : undefined;
    } catch {
        return undefined;
    }
}

export const ed25519JwkKind: SigningKeyKind<Ed25519KeyData> = {
    refusal:
        'does not hold a usable Ed25519 signing key. Restore it, or rotate by adding a signing key generation ' +
        '(PublicReaderKeyStack); never replace the key recipe-service signs with in place.',
    read: async (stored) => {
        const candidate = stored === undefined ? undefined : jsonObjectOf(stored);

        if (candidate === undefined) {
            return { state: 'absent' };
        }

        const parsed = publicReaderPrivateJwkSchema.safeParse(candidate);

        if (!parsed.success) {
            return { state: 'unusable' };
        }

        const { kty, crv, x, d, kid } = parsed.data;

        try {
            // Node derives the public half from `d`, so a stored `x` of another key shows here.
            const derived = createPublicKey(createPrivateKey({ key: { kty, crv, x, d }, format: 'jwk' })).export({
                format: 'jwk',
            });
            const usable = derived.x === x && kid === (await calculateJwkThumbprint({ kty, crv, x }));

            return usable ? { state: 'usable', data: dataOf(x, kid) } : { state: 'unusable' };
        } catch {
            return { state: 'unusable' };
        }
    },
    generate: async () => {
        const { x, d } = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' });

        if (x === undefined || d === undefined) {
            throw new Error('Node exported an Ed25519 key without its parts.');
        }

        const kid = await calculateJwkThumbprint({ kty: 'OKP', crv: 'Ed25519', x });

        return {
            value: JSON.stringify({ kty: 'OKP', crv: 'Ed25519', x, d, alg: PUBLIC_READER_TOKEN_ALG, kid }),
            data: dataOf(x, kid),
        };
    },
};
