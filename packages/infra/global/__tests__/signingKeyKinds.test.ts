/**
 * The life of a signing key, one table over both kinds of key: the RSA PEM of remote search and the Ed25519 JWK of the
 * public reader. Create writes only over a value that is no key; a stored key is never replaced; a secret that lost
 * its key is refused on Update; Delete touches nothing.
 */
import { generateKeyPairSync } from 'node:crypto';

import type { CloudFormationCustomResourceEvent } from 'aws-lambda';
import { calculateJwkThumbprint } from 'jose';
import { describe, expect, it } from 'vitest';

import { makePublicReaderTokenVector } from '@kitchensink/recipe-core/testing/public-reader-token';

import { ed25519JwkKind } from '../src/publicReaderSigningKey/ed25519JwkKind.js';
import { rsa2048PemKind } from '../src/remoteSearchSigningKey/rsa2048PemKind.js';
import {
    provisionSigningKey,
    type SigningKeyKind,
    type SigningKeyStore,
} from '../src/signingKey/signingKeyProvisioner.js';

const SECRET_ARN = 'arn:aws:secretsmanager:us-east-1:123456789012:secret:Key1Secret-AbCdEf';

/** What CloudFormation puts in a new secret: not JSON and not a PEM. */
const GENERATED_PLACEHOLDER = 'r7J#k2!pQx9Lw$vB3nZt8Ye5Mc6Ud4Hs';

/** One event of each type for the one secret. */
function makeEvent(RequestType: 'Create' | 'Update' | 'Delete'): CloudFormationCustomResourceEvent {
    const common = {
        ServiceToken: 'token',
        ResponseURL: 'https://example.test/response',
        StackId: 'stack',
        RequestId: 'request-1',
        LogicalResourceId: 'Key1',
        ResourceType: 'Custom::SigningKey',
        ResourceProperties: { ServiceToken: 'token', SecretArn: SECRET_ARN },
    };

    return RequestType === 'Create'
        ? { ...common, RequestType }
        : { ...common, RequestType, PhysicalResourceId: SECRET_ARN, OldResourceProperties: common.ResourceProperties };
}

/** A store over one in-memory value, recording every write. */
function memoryStore(initial: string | undefined): { store: SigningKeyStore; writes: string[] } {
    let value = initial;
    const writes: string[] = [];

    return {
        writes,
        store: {
            read: () => Promise.resolve(value),
            write: (_secretId, next) => {
                writes.push(next);
                value = next;

                return Promise.resolve();
            },
        },
    };
}

/** A freshly generated private JWK, as stored. */
async function storedJwk(): Promise<string> {
    return (await ed25519JwkKind.generate()).value;
}

const privatePem = (type: 'rsa' | 'ed25519'): string =>
    (type === 'rsa' ? generateKeyPairSync('rsa', { modulusLength: 3_072 }) : generateKeyPairSync('ed25519')).privateKey
        .export({ type: 'pkcs8', format: 'pem' })
        .toString();

interface KindRow {
    readonly label: string;
    readonly kind: SigningKeyKind<Readonly<Record<string, string>>>;
    /** A value that is a key of this kind's form and must never be replaced. */
    readonly unusable: () => Promise<string>;
}

const KINDS: readonly KindRow[] = [
    { label: 'rsa2048Pem', kind: rsa2048PemKind, unusable: () => Promise.resolve(privatePem('rsa')) },
    {
        label: 'ed25519Jwk',
        kind: ed25519JwkKind,
        unusable: () => Promise.resolve(JSON.stringify({ kty: 'OKP', crv: 'Ed25519', d: 'no-public-part' })),
    },
];

describe.each(KINDS)('the life of a $label signing key', ({ kind, unusable }) => {
    it.each([
        ['the value CloudFormation generated', GENERATED_PLACEHOLDER],
        ['no value', undefined],
    ])('Create over %s writes one key and answers its public half', async (_label, initial) => {
        const { store, writes } = memoryStore(initial);

        const result = await provisionSigningKey(makeEvent('Create'), store, kind);

        expect(result.outcome).toBe('generated');
        expect(writes).toHaveLength(1);
        await expect(kind.read(writes[0])).resolves.toStrictEqual({
            state: 'usable',
            data: result.outcome === 'deleted' ? {} : result.response.Data,
        });
    });

    it('Create and Update keep a stored key and answer the same public key', async () => {
        const { value } = await kind.generate();
        const { store, writes } = memoryStore(value);

        const created = await provisionSigningKey(makeEvent('Create'), store, kind);
        const updated = await provisionSigningKey(makeEvent('Update'), store, kind);

        expect([created.outcome, updated.outcome]).toStrictEqual(['reused', 'reused']);
        expect(updated.response).toStrictEqual(created.response);
        expect(writes).toStrictEqual([]);
    });

    it('Create and Update refuse a key that is not usable, and write nothing', async () => {
        const { store, writes } = memoryStore(await unusable());

        await expect(provisionSigningKey(makeEvent('Create'), store, kind)).rejects.toThrow(/signing key/u);
        await expect(provisionSigningKey(makeEvent('Update'), store, kind)).rejects.toThrow(/signing key/u);
        expect(writes).toStrictEqual([]);
    });

    it('Update of a secret that lost its key is refused', async () => {
        const { store, writes } = memoryStore(GENERATED_PLACEHOLDER);

        await expect(provisionSigningKey(makeEvent('Update'), store, kind)).rejects.toThrow(/signing key/u);
        expect(writes).toStrictEqual([]);
    });

    it('Delete touches nothing', async () => {
        const { store, writes } = memoryStore(await unusable());

        const { response } = await provisionSigningKey(makeEvent('Delete'), store, kind);

        expect(response).toStrictEqual({ PhysicalResourceId: SECRET_ARN });
        expect(writes).toStrictEqual([]);
    });
});

describe('ed25519Jwk', () => {
    // food-service reads this text and accepts the known token under it (its `publicRead.integration.test.ts`).
    it('publishes exactly the known public key for the known stored key', async () => {
        const { storedKey, publicJwk } = makePublicReaderTokenVector();

        await expect(ed25519JwkKind.read(storedKey)).resolves.toStrictEqual({
            state: 'usable',
            data: { PublicJwk: publicJwk },
        });
    });

    it('stores a private JWK that names its thumbprint, and answers the public members only', async () => {
        const { value, data } = await ed25519JwkKind.generate();
        const stored = JSON.parse(value) as Record<string, string>;
        const published = JSON.parse(data.PublicJwk) as Record<string, string>;

        expect(new Set(Object.keys(stored))).toStrictEqual(new Set(['alg', 'crv', 'd', 'kid', 'kty', 'x']));
        expect(published).toStrictEqual({
            kty: 'OKP',
            crv: 'Ed25519',
            x: stored['x'],
            kid: stored['kid'],
            alg: 'EdDSA',
            use: 'sig',
        });
        expect(stored['kid']).toBe(await calculateJwkThumbprint({ kty: 'OKP', crv: 'Ed25519', x: stored['x'] }));
    });

    it.each<[string, (foreign: Record<string, string>) => Record<string, string | undefined>]>([
        ['another key’s public part', (foreign) => ({ x: foreign['x'] })],
        ['another key’s kid', (foreign) => ({ kid: foreign['kid'] })],
        ['another algorithm', () => ({ alg: 'RS256' })],
        ['another key’s public part and its own kid', (foreign) => ({ x: foreign['x'], kid: foreign['kid'] })],
    ])('refuses a stored key with %s', async (_label, patchFrom) => {
        const foreign = JSON.parse(await storedJwk()) as Record<string, string>;
        const stored = JSON.parse(await storedJwk()) as Record<string, string>;

        await expect(ed25519JwkKind.read(JSON.stringify({ ...stored, ...patchFrom(foreign) }))).resolves.toStrictEqual({
            state: 'unusable',
        });
    });

    it.each([['7'], ['null'], ['[]'], ['"text"'], ['{"d":']])('reads %s as no key', async (value) => {
        await expect(ed25519JwkKind.read(value)).resolves.toStrictEqual({ state: 'absent' });
    });
});

describe('the remote search kind', () => {
    // An RSA-PSS key has the same PKCS#8 header and modulus, and CloudFront cannot verify with it.
    it('reads an RSA-PSS 2048 private key as unusable', async () => {
        const pem = generateKeyPairSync('rsa-pss', { modulusLength: 2048 })
            .privateKey.export({ type: 'pkcs8', format: 'pem' })
            .toString();

        await expect(rsa2048PemKind.read(pem)).resolves.toStrictEqual({ state: 'unusable' });
    });
});
