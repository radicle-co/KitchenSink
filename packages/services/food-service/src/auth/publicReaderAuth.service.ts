/**
 * Verifies the token recipe-service shows for a reader with no account
 * (specs/003A-signed-out-reading/contracts/publicReaderToken.md), with no network call. Every refusal is the same `401`.
 *
 * ⛔ A missing or damaged key set never stops food: every token is then refused. The stored value is never logged, and
 * a parse error is dropped without a name, because it can quote a part of the value.
 *
 * @module
 */
import { Logger, UnauthorizedException } from '@nestjs/common';
import { createLocalJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { z } from 'zod';

import { publicReaderPrivateJwkSchema } from '@kitchensink/recipe-core/public-reader-key';
import {
    PUBLIC_READER_TOKEN_ALG,
    PUBLIC_READER_TOKEN_AUDIENCE,
    PUBLIC_READER_TOKEN_ISSUER,
    PUBLIC_READER_TOKEN_SUBJECT,
} from '@kitchensink/recipe-core/public-reader-token';

/** The longest age, from `iat`, that a token is accepted at, whatever its `exp` says. */
const MAX_TOKEN_AGE_SECONDS = 120;

const CLOCK_TOLERANCE_SECONDS = 5;

/** The public half of each trusted key. Strict, so a set that holds a private part is refused whole. */
const publicKeySetSchema = z.strictObject({
    keys: z
        .array(publicReaderPrivateJwkSchema.omit({ d: true }).extend({ use: z.literal('sig') }))
        .min(1)
        .refine((keys) => new Set(keys.map((key) => key.kid)).size === keys.length),
});

/**
 * The key lookup a stored set gives. A value that holds no usable set is logged, without any part of it.
 *
 * @param stored - The environment's value.
 * @returns The lookup, or `undefined` when there is none.
 * @sideEffect Writes an error line for a value that is no key set.
 */
function keySetOf(stored: string | undefined): JWTVerifyGetKey | undefined {
    try {
        return createLocalJWKSet(publicKeySetSchema.parse(JSON.parse(stored ?? '')));
    } catch {
        new Logger('PublicReaderAuthService').error('the public-reader key set is not usable');

        return undefined;
    }
}

export class PublicReaderAuthService {
    private readonly keySet: JWTVerifyGetKey | undefined;

    public constructor(stored: string | undefined) {
        this.keySet = keySetOf(stored);
    }

    /**
     * Accept a public-reader token, or refuse it.
     *
     * @param token - The raw bearer token.
     * @throws {UnauthorizedException} (→ 401) on ANY failure, with no reason in it.
     * @sideEffect Reads the clock.
     */
    public async verify(token: string): Promise<void> {
        const { keySet } = this;

        if (keySet === undefined) {
            throw new UnauthorizedException();
        }

        try {
            await jwtVerify(
                token,
                (header, jws) => {
                    // `jose` accepts a header with no `kid` when the set holds one key.
                    if (header.kid === undefined) {
                        throw new UnauthorizedException();
                    }

                    return keySet(header, jws);
                },
                {
                    algorithms: [PUBLIC_READER_TOKEN_ALG],
                    issuer: PUBLIC_READER_TOKEN_ISSUER,
                    audience: PUBLIC_READER_TOKEN_AUDIENCE,
                    subject: PUBLIC_READER_TOKEN_SUBJECT,
                    requiredClaims: ['exp'],
                    maxTokenAge: MAX_TOKEN_AGE_SECONDS,
                    clockTolerance: CLOCK_TOLERANCE_SECONDS,
                },
            );
        } catch {
            throw new UnauthorizedException();
        }
    }
}
