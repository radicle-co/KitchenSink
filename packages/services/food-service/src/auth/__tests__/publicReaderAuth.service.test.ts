/**
 * Food's verifier of the public-reader token (specs/003A-signed-out-reading/contracts/publicReaderToken.md), over real
 * `jose` signatures. Each refused row changes ONE thing in a token or a key set that the row first shows is accepted,
 * so a wrong fixture cannot make a refusal pass.
 */
import { Logger, UnauthorizedException } from '@nestjs/common';
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK, type JWTPayload } from 'jose';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildPublicReaderClaims, PUBLIC_READER_TOKEN_ALG } from '@kitchensink/recipe-core/public-reader-token';

import { PublicReaderAuthService } from '../publicReaderAuth.service.js';

const NOW = 1_800_000_000;

interface TestKey {
    readonly privateKey: CryptoKey;
    readonly jwk: JWK;
}

let first: TestKey;
let second: TestKey;
let untrusted: TestKey;

/** One key and its public JWK in the shape the provisioner publishes. */
async function makeKey(kid: string): Promise<TestKey> {
    const pair = await generateKeyPair(PUBLIC_READER_TOKEN_ALG, { crv: 'Ed25519', extractable: true });
    const { x } = await exportJWK(pair.publicKey);

    return {
        privateKey: pair.privateKey,
        jwk: { kty: 'OKP', crv: 'Ed25519', x, kid, alg: PUBLIC_READER_TOKEN_ALG, use: 'sig' },
    };
}

const jwksOf = (...keys: readonly JWK[]): string => JSON.stringify({ keys });

interface TokenOptions {
    readonly key?: TestKey;
    readonly claims?: JWTPayload;
    readonly kid?: string | null;
}

/** A token as recipe-service signs it at `NOW`, with the row's one change. */
async function token({ key = first, claims = {}, kid = key.jwk.kid }: TokenOptions = {}): Promise<string> {
    const header = kid === null ? { alg: PUBLIC_READER_TOKEN_ALG } : { alg: PUBLIC_READER_TOKEN_ALG, kid };

    return new SignJWT({ ...buildPublicReaderClaims(NOW), ...claims })
        .setProtectedHeader(header as { alg: string })
        .sign(key.privateKey);
}

const verifierOf = (stored: string | undefined): PublicReaderAuthService => new PublicReaderAuthService(stored);

const accepts = (verifier: PublicReaderAuthService, jwt: string): Promise<void> =>
    expect(verifier.verify(jwt)).resolves.toBeUndefined();

const refuses = (verifier: PublicReaderAuthService, jwt: string): Promise<void> =>
    expect(verifier.verify(jwt)).rejects.toStrictEqual(new UnauthorizedException());

beforeAll(async () => {
    [first, second, untrusted] = await Promise.all([makeKey('one'), makeKey('two'), makeKey('one')]);
});

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW * 1_000);
});

afterEach(() => {
    vi.useRealTimers();
});

describe('PublicReaderAuthService.verify', () => {
    it.each([
        ['another issuer', { claims: { iss: 'urn:commise:identity-service' } }],
        ['another audience', { claims: { aud: 'urn:commise:food-service:erasure' } }],
        ['another subject', { claims: { sub: 'svc_recipe' } }],
        ['no iat', { claims: { iat: undefined } }],
        ['no exp', { claims: { exp: undefined } }],
        ['no kid, although the set holds one key', { kid: null }],
        ['a kid the set does not hold', { kid: 'three' }],
    ] satisfies [string, TokenOptions][])('refuses a token with %s', async (_name, change) => {
        const verifier = verifierOf(jwksOf(first.jwk));

        await accepts(verifier, await token());
        await refuses(verifier, await token(change));
    });

    it('refuses a signature of another key under a trusted kid', async () => {
        const verifier = verifierOf(jwksOf(first.jwk));

        await accepts(verifier, await token());
        await refuses(verifier, await token({ key: untrusted }));
    });

    it('refuses alg none and an HS256 token keyed with the public key', async () => {
        const verifier = verifierOf(jwksOf(first.jwk));
        const good = await token();
        const payload = good.split('.').at(1) ?? '';
        const none = `${Buffer.from('{"alg":"none","kid":"one"}').toString('base64url')}.${payload}.`;
        const confused = await new SignJWT({ ...buildPublicReaderClaims(NOW) })
            .setProtectedHeader({ alg: 'HS256', kid: 'one' })
            .sign(new TextEncoder().encode(JSON.stringify(first.jwk)));

        await accepts(verifier, good);
        await refuses(verifier, none);
        await refuses(verifier, confused);
    });

    it('refuses a value that is no token', async () => {
        const verifier = verifierOf(jwksOf(first.jwk));

        await accepts(verifier, await token());
        await refuses(verifier, 'not-a-token');
    });

    it.each([
        ["the signer's own token", {}, 64, 65],
        ['a token whose exp is far ahead', { exp: NOW + 3_600 }, 125, 126],
    ] satisfies [string, JWTPayload, number, number][])(
        'limits the life of %s from iat',
        async (_name, claims, lastAccepted, firstRefused) => {
            const verifier = verifierOf(jwksOf(first.jwk));
            const jwt = await token({ claims });

            vi.setSystemTime((NOW + lastAccepted) * 1_000);
            await accepts(verifier, jwt);

            vi.setSystemTime((NOW + firstRefused) * 1_000);
            await refuses(verifier, jwt);
        },
    );

    it('accepts an iat 5 s ahead and refuses 6 s ahead', async () => {
        const verifier = verifierOf(jwksOf(first.jwk));

        await accepts(verifier, await token({ claims: { iat: NOW + 5 } }));
        await refuses(verifier, await token({ claims: { iat: NOW + 6 } }));
    });

    it('accepts each key of a set of two', async () => {
        const verifier = verifierOf(jwksOf(first.jwk, second.jwk));

        await accepts(verifier, await token());
        await accepts(verifier, await token({ key: second }));
    });

    it.each([
        ['is missing', () => undefined],
        ['is empty', () => ''],
        ['is not JSON', () => '{"keys":[SECRET'],
        ['holds no key', () => jwksOf()],
        ['holds a private part', () => jwksOf({ ...first.jwk, d: 'SECRET' })],
        ['names one kid twice', () => jwksOf(first.jwk, { ...second.jwk, kid: 'one' })],
    ])('refuses every token when the key set %s, and logs one fixed line', async (_name, stored) => {
        const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        const jwt = await token();

        await accepts(verifierOf(jwksOf(first.jwk)), jwt);
        expect(logged).not.toHaveBeenCalled();

        const verifier = verifierOf(stored());

        await refuses(verifier, jwt);
        expect(logged.mock.calls).toStrictEqual([['the public-reader key set is not usable']]);

        logged.mockRestore();
    });
});
