/**
 * The public-reader token's cross-package wire contract (specs/003A-signed-out-reading/contracts/publicReaderToken.md):
 * recipe-service signs it and food-service verifies it, so each value is pinned here as a literal.
 */
import { describe, expect, it } from 'vitest';

import {
    PUBLIC_READER_TOKEN_ALG,
    PUBLIC_READER_TOKEN_AUDIENCE,
    PUBLIC_READER_TOKEN_ISSUER,
    PUBLIC_READER_TOKEN_SUBJECT,
    buildPublicReaderClaims,
} from '../publicReaderToken.js';

describe('public-reader token contract', () => {
    it('pins the algorithm, issuer, audience and subject', () => {
        expect(PUBLIC_READER_TOKEN_ALG).toBe('EdDSA');
        expect(PUBLIC_READER_TOKEN_ISSUER).toBe('urn:commise:recipe-service:public-reader');
        expect(PUBLIC_READER_TOKEN_AUDIENCE).toBe('urn:commise:food-service:public-read');
        expect(PUBLIC_READER_TOKEN_SUBJECT).toBe('svc_public-reader');
    });

    it('builds the whole claim set, expiring 60 seconds after it is issued', () => {
        expect(buildPublicReaderClaims(1_700_000_000)).toStrictEqual({
            iss: 'urn:commise:recipe-service:public-reader',
            aud: 'urn:commise:food-service:public-read',
            sub: 'svc_public-reader',
            iat: 1_700_000_000,
            exp: 1_700_000_060,
        });
    });
});
