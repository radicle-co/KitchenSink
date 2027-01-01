/**
 * What the real Sentry client sends from a worker after an error, read at a local intake: no S3 address from an
 * outgoing request. The workers' own `initObservability` sets the client up.
 */
import { createServer, request } from 'node:http';
import { createServer as createPlainServer, type AddressInfo, type LookupFunction, type Server } from 'node:net';
import { gunzipSync } from 'node:zlib';

import * as Sentry from '@sentry/aws-serverless';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { initObservability } from '../../../src/common/observability.js';

const ADDRESS = 'recipes/owner-key/recipe-key/photos/object';

const sent: string[] = [];

/** Sentry's intake. */
const server = createServer((incoming, answer) => {
    const chunks: Buffer[] = [];

    incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
    incoming.on('end', () => {
        const body = Buffer.concat(chunks);

        if (incoming.url?.includes('/envelope/') === true) {
            sent.push((incoming.headers['content-encoding'] === 'gzip' ? gunzipSync(body) : body).toString('utf8'));
        }

        answer.end('{}');
    });
});

/** Where the outgoing probe requests land: a plain socket, so the client records nothing about receiving them. */
const elsewhere = createPlainServer((socket) => {
    socket.once('data', () => socket.end('HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'));
});

/** The port of a server, once it listens on the loopback address. @sideEffect Listens. */
async function listen(on: Server): Promise<string> {
    await new Promise<void>((resolve) => on.listen(0, '127.0.0.1', resolve));

    return String((on.address() as AddressInfo).port);
}

/** Every host name of the probe resolves to the local server. */
const toLoopback: LookupFunction = (_hostname, options, callback) => {
    if (options.all === true) {
        callback(null, [{ address: '127.0.0.1', family: 4 }]);
    } else {
        callback(null, '127.0.0.1', 4);
    }
};

/** One request to the local server under any host name. @sideEffect One HTTP request. */
function call(url: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const outgoing = request(url, { method: 'POST', lookup: toLoopback }, (answer) => {
            answer.resume();
            answer.on('end', resolve);
        });

        outgoing.on('error', reject);
        outgoing.end();
    });
}

beforeAll(async () => {
    const port = await listen(server);
    const target = await listen(elsewhere);

    initObservability({ SENTRY_DSN: `http://key@127.0.0.1:${port}/1`, SENTRY_TRACES_SAMPLE_RATE: '1' });
    await Sentry.startSpan({ name: 'probe' }, async () => {
        await call(`http://bucket.s3.us-east-1.amazonaws.com:${target}/${ADDRESS}`);
        await call(`http://visible.example.test:${target}/seen`);
    });
    Sentry.captureException(new Error('probe failure'));
    await Sentry.flush(5000);
});

afterAll(async () => {
    await Sentry.close(1000);
    server.closeAllConnections();
    server.close();
    elsewhere.close();
});

describe('what Sentry sends from a worker', () => {
    it('holds the error and the outgoing call to another host, so it records at all', () => {
        expect(sent.join('\n')).toContain('probe failure');
        expect(sent.join('\n')).toContain('visible.example.test');
    });

    it('holds no address of an S3 request', () => {
        expect(sent.join('\n')).not.toContain(ADDRESS);
    });
});
