/**
 * One known public-reader key and token (specs/003A-signed-out-reading/contracts/publicReaderToken.md). An Ed25519
 * signature is fixed by key and bytes, so a test that shows recipe-service's signer makes exactly this token, and one
 * that shows food-service accepts exactly it, together show that food accepts what recipe signs.
 *
 * ⛔ Built with `node:crypto` from written-out values and none of the constants under test, or a wrong value would be
 * wrong on both sides. The order of the claims is part of the bytes: after a pure reorder in the signer, this follows.
 *
 * @module
 */
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';

/** The key as stored and as published, and the token it signs at `issuedAtSeconds`. */
export interface PublicReaderTokenVector {
    /** The secret's value: the private JWK as JSON text. */
    readonly storedKey: string;
    /** One entry of the key set: the public JWK as JSON text. */
    readonly publicJwk: string;
    readonly issuedAtSeconds: number;
    readonly token: string;
}

const base64url = (value: string | Buffer): string => Buffer.from(value).toString('base64url');

/**
 * The known key and token. Pure: the same values on each call.
 *
 * @returns The vector.
 */
export function makePublicReaderTokenVector(): PublicReaderTokenVector {
    // An Ed25519 private key is a 32-byte seed; the prefix makes it a PKCS#8 document.
    const privateKey = createPrivateKey({
        key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.alloc(32, 7)]),
        format: 'der',
        type: 'pkcs8',
    });
    const { x = '' } = createPublicKey(privateKey).export({ format: 'jwk' });
    const { d = '' } = privateKey.export({ format: 'jwk' });
    // RFC 7638: the required members in lexicographic order.
    const kid = base64url(createHash('sha256').update(`{"crv":"Ed25519","kty":"OKP","x":"${x}"}`).digest());
    const issuedAtSeconds = 1_800_000_000;

    const head = base64url(JSON.stringify({ alg: 'EdDSA', kid }));
    const claims = base64url(
        JSON.stringify({
            iss: 'urn:commise:recipe-service:public-reader',
            aud: 'urn:commise:food-service:public-read',
            sub: 'svc_public-reader',
            iat: issuedAtSeconds,
            exp: issuedAtSeconds + 60,
        }),
    );

    const unsigned = `${head}.${claims}`;

    return {
        storedKey: JSON.stringify({ kty: 'OKP', crv: 'Ed25519', x, d, alg: 'EdDSA', kid }),
        publicJwk: JSON.stringify({ kty: 'OKP', crv: 'Ed25519', x, kid, alg: 'EdDSA', use: 'sig' }),
        issuedAtSeconds,
        token: `${unsigned}.${base64url(sign(null, Buffer.from(unsigned), privateKey))}`,
    };
}
