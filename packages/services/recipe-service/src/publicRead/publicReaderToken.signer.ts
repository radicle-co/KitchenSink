/**
 * Signs the token recipe-service shows food-service for a reader with no account
 * (specs/003A-signed-out-reading/contracts/publicReaderToken.md). Its first caller comes with the public read (U4b-1).
 *
 * ⛔ A missing or damaged key never stops the service: the signer is then not usable and makes no token. A parse error
 * is dropped without a name, because it can quote a part of the key.
 *
 * @pattern Adapter — the stored private JWK to one signed token for each call
 * @module
 */
import { createPrivateKey, type KeyObject } from 'node:crypto';

import { Logger } from '@nestjs/common';
import { SignJWT } from 'jose';

import { publicReaderPrivateJwkSchema } from '@kitchensink/recipe-core/public-reader-key';
import { PUBLIC_READER_TOKEN_ALG, buildPublicReaderClaims } from '@kitchensink/recipe-core/public-reader-token';

/** The imported key and the id that food-service finds its public half by. */
interface SigningKey {
    readonly key: KeyObject;
    readonly kid: string;
}

/**
 * The key a stored value holds. A value that holds none is logged, without any part of it.
 *
 * @param stored - The secret's value.
 * @returns The key, or `undefined` when there is none.
 * @sideEffect Writes an error line for a stored value that is no key.
 */
function signingKeyOf(stored: string | undefined): SigningKey | undefined {
    if (stored === undefined) {
        return undefined;
    }

    try {
        const { kty, crv, x, d, kid } = publicReaderPrivateJwkSchema.parse(JSON.parse(stored));

        return { key: createPrivateKey({ key: { kty, crv, x, d }, format: 'jwk' }), kid };
    } catch {
        new Logger('PublicReaderTokenSigner').error('the public-reader signing key is not usable');

        return undefined;
    }
}

export class PublicReaderTokenSigner {
    private readonly signingKey: SigningKey | undefined;

    public constructor(stored: string | undefined) {
        this.signingKey = signingKeyOf(stored);
    }

    /** Whether the stored value was a usable key. */
    public get isUsable(): boolean {
        return this.signingKey !== undefined;
    }

    /**
     * A token for one call, issued now.
     *
     * @returns The compact JWS, or `undefined` without a usable key.
     * @sideEffect Reads the clock.
     */
    public async sign(): Promise<string | undefined> {
        if (this.signingKey === undefined) {
            return undefined;
        }

        const claims = buildPublicReaderClaims(Math.floor(Date.now() / 1_000));

        return new SignJWT({ ...claims })
            .setProtectedHeader({ alg: PUBLIC_READER_TOKEN_ALG, kid: this.signingKey.kid })
            .sign(this.signingKey.key);
    }
}
