/**
 * Integration: the age claim through the REAL verifier (003B-FR-016, T143), over tokens signed here.
 */
import { describe, expect, it } from 'vitest';

import { verifyClerkToken } from '../src/clerkVerify.js';
import { AZP, keypair, sign } from './support/signedToken.js';

const trusted = keypair();
const config = { jwtKey: trusted.publicPem, authorizedParties: [AZP] };

describe('verifyClerkToken — the age claim from a really signed token', () => {
    it.each([
        ['public_metadata', { public_metadata: { ageFloorMet: 16 } }, true],
        ['the top level only', { ageFloorMet: 16 }, false],
        ['unsafe_metadata only (user-writable from the browser)', { unsafe_metadata: { ageFloorMet: 16 } }, false],
    ])('decides from %s', async (_place, claims, expected) => {
        const verified = await verifyClerkToken(sign(trusted.privatePem, claims), config);

        expect(verified.publishAgeMet).toBe(expected);
    });
});
