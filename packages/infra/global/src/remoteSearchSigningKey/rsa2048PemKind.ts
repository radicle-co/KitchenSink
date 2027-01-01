/**
 * The remote search CloudFront signing key (ADR-0055 point 7): an RSA-2048 PKCS#8 PEM, published as the SPKI PEM that
 * CloudFront's public keys take.
 *
 * @pattern Strategy — one kind of signing key
 * @module
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject } from 'node:crypto';

import type { SigningKeyKind } from '../signingKey/signingKeyProvisioner.js';

/** The key size CloudFront accepts for a trusted key group's public key. */
const CLOUDFRONT_RSA_MODULUS_BITS = 2_048;

/** The first line of a PEM private key: PKCS#8, or PKCS#1 for RSA. */
const PEM_PRIVATE_KEY = /^-----BEGIN (?:RSA )?PRIVATE KEY-----\n/u;

/** The attribute the stack reads. */
type RsaKeyData = { readonly PublicKeyPem: string };

/**
 * The data a private key publishes. Pure.
 *
 * @param privateKey - The private key.
 * @returns Its SubjectPublicKeyInfo PEM.
 */
function dataOf(privateKey: KeyObject): RsaKeyData {
    return { PublicKeyPem: createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }).toString() };
}

export const rsa2048PemKind: SigningKeyKind<RsaKeyData> = {
    refusal:
        'does not hold a usable RSA-2048 signing key. Restore it, or rotate by adding a signing key generation ' +
        '(RemoteSearchSharedStack); never replace the key food signs with in place.',
    read: (stored) => {
        if (stored === undefined || !PEM_PRIVATE_KEY.test(stored)) {
            return Promise.resolve({ state: 'absent' });
        }

        try {
            const key = createPrivateKey(stored);
            const usable =
                key.asymmetricKeyType === 'rsa' &&
                key.asymmetricKeyDetails?.modulusLength === CLOUDFRONT_RSA_MODULUS_BITS;

            return Promise.resolve(usable ? { state: 'usable', data: dataOf(key) } : { state: 'unusable' });
        } catch {
            return Promise.resolve({ state: 'unusable' });
        }
    },
    generate: () => {
        const { privateKey } = generateKeyPairSync('rsa', { modulusLength: CLOUDFRONT_RSA_MODULUS_BITS });

        return Promise.resolve({
            value: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
            data: dataOf(privateKey),
        });
    },
};
