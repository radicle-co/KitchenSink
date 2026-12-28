/**
 * What the drop does when it runs where no `test.env` pin applies: in vitest's main process, or in a process of its own.
 * `tests/e2e/runDatabases.e2e.test.ts` proves the deletes on a real LocalStack, but its workers are already pinned.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { dropRunLocalStack } from '../dropRunLocalStack.js';

const TOKEN = '1700000000123456';
const EVERY_SERVICE = ['sqs', 's3', 'dynamodb'] as const;

describe('dropRunLocalStack', () => {
    let server: Server;
    let endpoint: string;
    let signatures: string[];

    beforeEach(async () => {
        signatures = [];
        server = createServer((request, response) => {
            signatures.push(request.headers.authorization ?? 'unsigned');
            // S3 speaks XML, and SQS and DynamoDB speak JSON to a POST.
            response.end(request.method === 'POST' ? '{}' : '<ListAllMyBucketsResult/>');
        });
        await new Promise<void>((resolve) => {
            server.listen(0, '127.0.0.1', resolve);
        });
        endpoint = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;

        vi.stubEnv('AWS_ENDPOINT_URL', endpoint);
        vi.stubEnv('AWS_ACCESS_KEY_ID', 'REALKEY');
        vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'realSecret');
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
        server.close();
    });

    it('⛔ signs with the dummy key, not with the key in the environment', async () => {
        await dropRunLocalStack(TOKEN, EVERY_SERVICE);

        expect(signatures).toHaveLength(EVERY_SERVICE.length);
        expect(signatures.filter((signature) => !signature.includes('Credential=test/'))).toEqual([]);
    });

    it('⛔ refuses an endpoint off this machine', async () => {
        vi.stubEnv('AWS_ENDPOINT_URL', 'https://sqs.us-east-1.amazonaws.com');

        await expect(dropRunLocalStack(TOKEN, EVERY_SERVICE)).rejects.toThrow(/amazonaws/u);
    });

    it('warns, and does not fail, when nothing listens: a database-only run needs no LocalStack', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        await new Promise((resolve) => {
            server.close(resolve);
        });

        await dropRunLocalStack(TOKEN, EVERY_SERVICE);

        expect(warn).toHaveBeenCalledWith(expect.stringContaining(endpoint));
    });

    it('fails when LocalStack answers with an error', async () => {
        server.removeAllListeners('request').on('request', (_request, response) => {
            response.statusCode = 400;
            response.end('{}');
        });

        await expect(dropRunLocalStack(TOKEN, ['sqs'])).rejects.toThrow(/could not check or delete.*sqs/u);
    });
});
