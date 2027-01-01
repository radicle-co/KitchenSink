/**
 * The fingerprint key reader as the service wires it: Nest's injector, the config value and the REAL
 * `SecretsManagerClient`, with only its transport replaced. What it proves is what a failing AWS answer becomes, and
 * that nothing of the answer or the secret's address gets out.
 */
import 'reflect-metadata';

import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';

import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { Logger } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isFingerprintKeyError } from '@kitchensink/wording-fingerprint/keyring';

import {
    FINGERPRINT_SECRETS_CLIENT,
    FingerprintKeyModule,
} from '../../../src/import/publicVersion/fingerprintKey.module.js';
import {
    FingerprintKeys,
    fingerprintSecretsClientConfig,
    secretsManagerSecretText,
} from '../../../src/import/publicVersion/fingerprintKey.js';

const SECRET_NAME = 'kitchensink-recipe-sandbox-fingerprint-keyring';
const ARN = `arn:aws:secretsmanager:us-east-1:123456789012:secret:${SECRET_NAME}-Ab12Cd`;
const KEY = 'PLANTEDkey'.padEnd(43, 'x');

const logged: string[] = [];

beforeEach(() => {
    logged.length = 0;

    const keep = (...parts: unknown[]): void => {
        logged.push(parts.map(String).join(' '));
    };

    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
        vi.spyOn(console, level).mockImplementation(keep);
    }

    for (const level of ['log', 'warn', 'error', 'debug'] as const) {
        vi.spyOn(Logger.prototype, level).mockImplementation(keep);
    }
});

afterEach(() => {
    vi.restoreAllMocks();
});

/** The keys as the module builds them, over a transport that answers every request the same way. */
async function keysAnswering(
    statusCode: number,
    body: unknown,
    config: Record<string, string> = { FINGERPRINT_KEYRING_SECRET: SECRET_NAME },
) {
    const handle = vi.fn(() =>
        Promise.resolve({
            response: {
                statusCode,
                headers: { 'content-type': 'application/x-amz-json-1.1' },
                body: Readable.from([JSON.stringify(body)]),
            },
        }),
    );
    const moduleRef = await Test.createTestingModule({
        imports: [
            ConfigModule.forRoot({
                isGlobal: true,
                ignoreEnvFile: true,
                ignoreEnvVars: true,
                load: [() => config],
            }),
            FingerprintKeyModule,
        ],
    })
        .overrideProvider(FINGERPRINT_SECRETS_CLIENT)
        .useValue(
            new SecretsManagerClient({
                region: 'us-east-1',
                credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
                requestHandler: { handle },
                maxAttempts: 1,
            }),
        )
        .compile();

    return { keys: moduleRef.get(FingerprintKeys), handle };
}

/** The fault a read ends in, and everything it could put in a log or an error report. */
async function faultOf(keys: FingerprintKeys) {
    const error = await keys.newest().then(
        () => undefined,
        (caught: unknown) => caught,
    );

    if (!isFingerprintKeyError(error)) {
        throw new Error('expected a FingerprintKeyError');
    }

    return { error, written: [error.message, error.stack, String(error.cause), JSON.stringify(error), ...logged] };
}

describe('the fingerprint key reader of the service', () => {
    it('reads the named secret and gives its key', async () => {
        const { keys, handle } = await keysAnswering(200, { ARN, SecretString: JSON.stringify({ 1: KEY }) });

        await expect(keys.newest()).resolves.toEqual({ keyVersion: 1, key: KEY });
        expect(handle).toHaveBeenCalledTimes(1);
    });

    it.each(['AccessDeniedException', 'ResourceNotFoundException', 'ThrottlingException'])(
        'turns %s into unreadable and keeps only its name',
        async (name) => {
            const { keys } = await keysAnswering(400, { __type: name, message: `no access to ${ARN} ${KEY}` });

            const { error, written } = await faultOf(keys);

            expect(error.reason).toBe('unreadable');
            expect(error.sourceName).toBe(name);
            expect(written.join('\n')).not.toMatch(/arn:aws|PLANTED/);
        },
    );

    it('answers a secret with no text as unreadable', async () => {
        const { keys } = await keysAnswering(200, { ARN, SecretString: '' });

        await expect(faultOf(keys)).resolves.toMatchObject({ error: { reason: 'unreadable' } });
    });

    it('starts without the setting and answers unreadable without a call', async () => {
        const { keys, handle } = await keysAnswering(200, {}, {});

        await expect(faultOf(keys)).resolves.toMatchObject({ error: { reason: 'unreadable' } });
        expect(handle).not.toHaveBeenCalled();
    });

    it('gives up on an answer that starts and then stops, as unreadable', async () => {
        const server = createServer((_request, response) => {
            response.writeHead(200, { 'content-type': 'application/x-amz-json-1.1', 'content-length': '1000' });
            response.write('{');
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const { port } = server.address() as AddressInfo;
        const client = new SecretsManagerClient({
            ...fingerprintSecretsClientConfig('us-east-1', 200),
            endpoint: `http://127.0.0.1:${port}`,
            credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
        });

        try {
            const keys = new FingerprintKeys(secretsManagerSecretText(client, SECRET_NAME));

            await expect(faultOf(keys)).resolves.toMatchObject({ error: { reason: 'unreadable' } });
        } finally {
            client.destroy();
            server.closeAllConnections();
            server.close();
        }
    }, 5_000);
});
