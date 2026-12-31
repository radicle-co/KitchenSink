/**
 * The public-reader token: the wire contract by which recipe-service asks food-service for names and nutrition for a
 * reader with no account (specs/003A-signed-out-reading/contracts/publicReaderToken.md). recipe-service signs it and
 * food-service verifies it, so both read these values from here. It names no user and no recipe.
 *
 * ⛔ One-way door: issuer, audience and algorithm. Both ends are ours, so a change is a deploy order, but a token
 * made with one value and verified against another fails every public read.
 *
 * @pattern Value Object — the whole claim set of one token
 * @module
 */

/** The `iss` of every public-reader token. */
export const PUBLIC_READER_TOKEN_ISSUER = 'urn:commise:recipe-service:public-reader';

/** The `aud`: food-service's internal public-read routes and nothing else. */
export const PUBLIC_READER_TOKEN_AUDIENCE = 'urn:commise:food-service:public-read';

/** The `sub`: the principal food-service answers as. It sees no private food. */
export const PUBLIC_READER_TOKEN_SUBJECT = 'svc_public-reader';

/** The one JWS algorithm (Ed25519). The verifier pins it, so `alg: none` and an `HS256` swap are refused. */
export const PUBLIC_READER_TOKEN_ALG = 'EdDSA';

/** Seconds between `iat` and `exp`. A token is made for one call to food and never kept. */
const PUBLIC_READER_TOKEN_LIFETIME_SECONDS = 60;

/** The registered claims of one public-reader token. */
export interface PublicReaderClaims {
    readonly iss: typeof PUBLIC_READER_TOKEN_ISSUER;
    readonly aud: typeof PUBLIC_READER_TOKEN_AUDIENCE;
    readonly sub: typeof PUBLIC_READER_TOKEN_SUBJECT;
    readonly iat: number;
    readonly exp: number;
}

/**
 * The claim set of one token. Pure.
 *
 * @param issuedAtSeconds - Now, in whole seconds since the epoch.
 * @returns The claims.
 */
export function buildPublicReaderClaims(issuedAtSeconds: number): PublicReaderClaims {
    return {
        iss: PUBLIC_READER_TOKEN_ISSUER,
        aud: PUBLIC_READER_TOKEN_AUDIENCE,
        sub: PUBLIC_READER_TOKEN_SUBJECT,
        iat: issuedAtSeconds,
        exp: issuedAtSeconds + PUBLIC_READER_TOKEN_LIFETIME_SECONDS,
    };
}
