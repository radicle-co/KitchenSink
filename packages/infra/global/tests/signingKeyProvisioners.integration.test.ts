/**
 * The REAL signing key provisioner handlers, one per kind of key — the modules the provider framework invokes — over
 * the REAL AWS SDK, against a loopback stand-in for Secrets Manager's JSON API, reached through
 * `AWS_ENDPOINT_URL_SECRETS_MANAGER`.
 *
 * What a unit test cannot show and this does: the reads and writes that cross the wire (one read and one write to
 * create a key, one read and no write to keep it), that a binary secret reads as holding no key, and that the private
 * key reaches the secret and nothing else: not the answer CloudFormation receives, not the log.
 */
import { createSign, createVerify } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { CloudFormationCustomResourceEvent } from 'aws-lambda';
import { CompactSign, compactVerify, importJWK } from 'jose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { publicReaderPrivateJwkSchema } from '@kitchensink/recipe-core/public-reader-key';

import type { SigningKeyResponse } from '../src/signingKey/signingKeyProvisioner.js';

const SECRET_ARN = 'arn:aws:secretsmanager:us-east-1:123456789012:secret:SigningKey1Secret-AbCdEf';

/** The value CloudFormation generates for a new secret, before the provisioner writes the key. */
const GENERATED_PLACEHOLDER = 'r7J#k2!pQx9Lw$vB3nZt8Ye5Mc6Ud4Hs';

/** What the stand-in holds, and what reached it. */
interface SecretsStandIn {
    value: { readonly SecretString: string } | { readonly SecretBinary: string } | undefined;
    refuseReads: number;
    readonly operations: string[];
}

const standIn: SecretsStandIn = { value: undefined, refuseReads: 0, operations: [] };

/**
 * Answer one Secrets Manager request.
 *
 * @param request - The request.
 * @param body - Its parsed body.
 * @param response - The response.
 * @sideEffect Records the request, may store the value, writes the response.
 */
function answer(request: IncomingMessage, body: Record<string, unknown>, response: ServerResponse): void {
    const operation = String(request.headers['x-amz-target'] ?? '');
    const json = { 'content-type': 'application/x-amz-json-1.1' };

    standIn.operations.push(operation);

    if (body['SecretId'] !== SECRET_ARN) {
        response.writeHead(400, json).end(JSON.stringify({ __type: 'ResourceNotFoundException' }));

        return;
    }

    if (operation === 'secretsmanager.GetSecretValue') {
        if (standIn.refuseReads > 0) {
            standIn.refuseReads -= 1;
            response.writeHead(400, json).end(JSON.stringify({ __type: 'AccessDeniedException' }));

            return;
        }

        response.writeHead(200, json).end(JSON.stringify({ ARN: SECRET_ARN, VersionId: 'v1', ...standIn.value }));

        return;
    }

    if (operation === 'secretsmanager.PutSecretValue' && typeof body['SecretString'] === 'string') {
        standIn.value = { SecretString: body['SecretString'] };
        response.writeHead(200, json).end(JSON.stringify({ ARN: SECRET_ARN, VersionId: 'v2' }));

        return;
    }

    response.writeHead(400, json).end(JSON.stringify({ __type: 'UnknownOperationException' }));
}

const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];

    request.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
    });
    request.on('end', () => {
        const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');

        answer(request, typeof parsed === 'object' && parsed !== null ? { ...parsed } : {}, response);
    });
});

/** A provisioner's entry point. */
type Handler = (event: CloudFormationCustomResourceEvent) => Promise<SigningKeyResponse>;

/** Everything the handler wrote to the console during the current case. */
let written = '';

beforeAll(async () => {
    await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', resolve);
    });

    const address = server.address();
    const port = typeof address === 'object' && address !== null ? (address satisfies AddressInfo).port : 0;

    vi.stubEnv('AWS_ENDPOINT_URL_SECRETS_MANAGER', `http://127.0.0.1:${String(port)}`);
    vi.stubEnv('AWS_REGION', 'us-east-1');
    vi.stubEnv('AWS_ACCESS_KEY_ID', 'integration-access-key');
    vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'integration-secret-key');
});

beforeEach(async () => {
    standIn.value = { SecretString: GENERATED_PLACEHOLDER };
    standIn.refuseReads = 0;
    standIn.operations.length = 0;
    written = '';

    vi.resetModules();

    for (const method of ['log', 'error', 'warn', 'info'] as const) {
        vi.spyOn(console, method).mockImplementation((...parts: unknown[]) => {
            written += `${parts.map(String).join(' ')}\n`;
        });
    }
});

afterEach(() => {
    vi.restoreAllMocks();
});

afterAll(async () => {
    vi.unstubAllEnvs();
    await new Promise<void>((resolve) => {
        server.close(() => {
            resolve();
        });
        server.closeAllConnections();
    });
});

/** The private key the stand-in holds now. */
function storedKey(): string {
    return standIn.value !== undefined && 'SecretString' in standIn.value ? standIn.value.SecretString : '';
}

/** What differs from one kind of signing key to the next. */
interface KindUnderTest {
    readonly name: string;
    readonly resourceType: string;
    readonly logMessage: string;
    /** The attribute of the answer that carries the public half. */
    readonly attribute: string;
    /** Text that only a private key carries. */
    readonly privateMarker: RegExp;
    /** Asserts that the published text is a public key of this kind and nothing more. */
    assertPublicOnly(published: string): void;
    load(): Promise<{ readonly handler: Handler }>;
    /** Asserts that the stored value is a private key of this kind, and returns its secret part. */
    secretPartOf(stored: string): string;
    /** Whether a signature by the stored key verifies under the published public half. */
    verifies(stored: string, published: string): Promise<boolean>;
}

/** The public half as recipe-core's names describe it, with whatever else it carries kept for the comparison. */
const publishedJwkSchema = publicReaderPrivateJwkSchema.omit({ d: true }).loose();

const KINDS: readonly KindUnderTest[] = [
    {
        name: 'remote search',
        resourceType: 'Custom::CloudFrontSigningKey',
        logMessage: 'remote search signing key provisioned',
        attribute: 'PublicKeyPem',
        privateMarker: /PRIVATE KEY/u,
        assertPublicOnly: (published) => {
            expect(published).toMatch(/^-----BEGIN PUBLIC KEY-----\n/u);
        },
        load: () => import('../src/remoteSearchSigningKey/handler.js'),
        secretPartOf: (stored) => {
            const body = stored.split('\n').slice(1, -2).join('');

            expect(stored).toMatch(/^-----BEGIN PRIVATE KEY-----\n/u);
            expect(body.length).toBeGreaterThan(1_000);

            return body.slice(0, 64);
        },
        verifies: (stored, published) => {
            const policy = 'the policy CloudFront verifies';

            return Promise.resolve(
                createVerify('RSA-SHA1')
                    .update(policy)
                    .verify(published, createSign('RSA-SHA1').update(policy).sign(stored)),
            );
        },
    },
    {
        name: 'public reader',
        resourceType: 'Custom::PublicReaderSigningKey',
        logMessage: 'public reader signing key provisioned',
        attribute: 'PublicJwk',
        privateMarker: /"d":/u,
        assertPublicOnly: (published) => {
            expect(new Set(Object.keys(publishedJwkSchema.parse(JSON.parse(published))))).toStrictEqual(
                new Set(['kty', 'crv', 'x', 'kid', 'alg', 'use']),
            );
        },
        load: () => import('../src/publicReaderSigningKey/handler.js'),
        secretPartOf: (stored) => {
            const { d } = publicReaderPrivateJwkSchema.parse(JSON.parse(stored));

            expect(d).toHaveLength(43);

            return d;
        },
        verifies: async (stored, published) => {
            const key = publicReaderPrivateJwkSchema.parse(JSON.parse(stored));
            const jwk = publishedJwkSchema.parse(JSON.parse(published));
            const token = await new CompactSign(new TextEncoder().encode('claims'))
                .setProtectedHeader({ alg: key.alg, kid: key.kid })
                .sign(await importJWK(key, key.alg));

            expect(jwk).toMatchObject({ kty: key.kty, crv: key.crv, x: key.x, kid: key.kid, alg: key.alg, use: 'sig' });
            await compactVerify(token, await importJWK(jwk, jwk.alg));

            return true;
        },
    },
];

describe.each(KINDS)('the $name signing key provisioner — over the wire', (kind) => {
    let handler: Handler;

    /** The fields every event shares. */
    const common = {
        ServiceToken: 'arn:aws:lambda:us-east-1:123456789012:function:framework-onEvent',
        ResponseURL: 'https://cloudformation-custom-resource-response-useast1.s3.amazonaws.com/response',
        StackId: 'arn:aws:cloudformation:us-east-1:123456789012:stack/kitchensink-signing-keys-sandbox/guid',
        RequestId: 'request-1',
        LogicalResourceId: 'SigningKey1',
        ResourceType: kind.resourceType,
        ResourceProperties: { ServiceToken: 'token', SecretArn: SECRET_ARN },
    };

    const CREATE: CloudFormationCustomResourceEvent = { ...common, RequestType: 'Create' };
    const UPDATE: CloudFormationCustomResourceEvent = {
        ...common,
        RequestType: 'Update',
        PhysicalResourceId: SECRET_ARN,
        OldResourceProperties: common.ResourceProperties,
    };
    const DELETE: CloudFormationCustomResourceEvent = {
        ...common,
        RequestType: 'Delete',
        PhysicalResourceId: SECRET_ARN,
    };

    /**
     * The public key an answer carries.
     *
     * @param response - The handler's response.
     * @returns The published text.
     */
    function publicKeyOf(response: SigningKeyResponse): string {
        const published = 'Data' in response ? response.Data[kind.attribute] : undefined;

        if (published === undefined) {
            throw new Error('expected a public key in the response');
        }

        return published;
    }

    beforeEach(async () => {
        ({ handler } = await kind.load());
    });

    it('creates a key with one read and one write, and answers with its public half', async () => {
        const response = await handler(CREATE);

        expect(standIn.operations).toStrictEqual(['secretsmanager.GetSecretValue', 'secretsmanager.PutSecretValue']);
        kind.secretPartOf(storedKey());
        await expect(kind.verifies(storedKey(), publicKeyOf(response))).resolves.toBe(true);
    });

    it('creates a key over a secret that reads as binary', async () => {
        standIn.value = { SecretBinary: Buffer.from('binary').toString('base64') };

        await handler(CREATE);

        expect(kind.secretPartOf(storedKey())).not.toBe('');
    });

    it('keeps the key on an Update: one read, no write, the same public key', async () => {
        const created = await handler(CREATE);
        const key = storedKey();

        standIn.operations.length = 0;

        const updated = await handler(UPDATE);

        expect(standIn.operations).toStrictEqual(['secretsmanager.GetSecretValue']);
        expect(storedKey()).toBe(key);
        expect(publicKeyOf(updated)).toBe(publicKeyOf(created));
    });

    it('fails an Update over a secret that lost its key, and writes nothing', async () => {
        await expect(handler(UPDATE)).rejects.toThrow(/signing key/u);
        expect(standIn.operations).toStrictEqual(['secretsmanager.GetSecretValue']);
        expect(storedKey()).toBe(GENERATED_PLACEHOLDER);
    });

    it('touches nothing on Delete', async () => {
        await expect(handler(DELETE)).resolves.toStrictEqual({ PhysicalResourceId: SECRET_ARN });
        expect(standIn.operations).toStrictEqual([]);
    });

    it('fails the event, and writes nothing, when the secret cannot be read', async () => {
        standIn.refuseReads = 1;

        await expect(handler(CREATE)).rejects.toThrow();
        expect(standIn.operations).toStrictEqual(['secretsmanager.GetSecretValue']);
        expect(storedKey()).toBe(GENERATED_PLACEHOLDER);
    });

    it('keeps the private key out of its answer and its log', async () => {
        const response = await handler(CREATE);
        const secretPart = kind.secretPartOf(storedKey());

        // Non-vacuity: the log was captured, and it is this event's line.
        expect(written).toContain(kind.logMessage);
        expect(secretPart).not.toBe('');
        expect(JSON.stringify(response)).not.toContain(secretPart);
        expect(written).not.toContain(secretPart);
        kind.assertPublicOnly(publicKeyOf(response));
        expect(written).not.toMatch(kind.privateMarker);
    });
});
