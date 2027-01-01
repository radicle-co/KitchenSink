/**
 * A real in-process HTTP server for the client's integration specs: it answers canned responses in order and records
 * what arrived on the socket.
 */
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { text } from 'node:stream/consumers';

import { CONTRACT_HASH } from '@kitchensink/schema-recipe';

/** A single request as observed on the server socket. */
export interface ReceivedRequest {
    readonly method: string;
    readonly url: string;
    readonly body: string;
}

/** A programmable response the test server returns for the Nth request (last entry repeats). */
export interface CannedResponse {
    readonly status: number;
    readonly json?: unknown;
}

/** A booted test server: its base URL, the API requests it received (in order), and a shutdown hook. */
export interface TestServer {
    readonly baseUrl: string;
    readonly received: ReceivedRequest[];
    close(): Promise<void>;
}

/**
 * Boot a real HTTP server answering each request with the next {@link CannedResponse} (the last repeats).
 *
 * `/health` is the drift-layer-3 skew probe and is answered OUT OF BAND — outside the canned sequence and
 * outside `received`: letting it consume a queued response would silently shift every sequenced scenario by one.
 *
 * @sideEffect Opens a listening TCP socket on an ephemeral localhost port.
 */
export async function startServer(responses: readonly CannedResponse[]): Promise<TestServer> {
    const received: ReceivedRequest[] = [];
    let i = 0;

    const answer = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
        const body = await text(req);
        const url = req.url ?? '';

        if (url === '/health') {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ status: 'ok', service: 'recipe', contractHash: CONTRACT_HASH }));

            return;
        }

        received.push({ method: req.method ?? '', url, body });

        const canned = responses.at(Math.min(i, responses.length - 1));
        i += 1;

        if (canned === undefined) {
            throw new Error('the test server was started with no response');
        }

        res.writeHead(canned.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(canned.json ?? {}));
    };

    const server = createServer((req, res) => {
        void answer(req, res);
    });

    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();

    if (address === null || typeof address === 'string') {
        throw new Error('the test server has no TCP port');
    }

    return {
        baseUrl: `http://127.0.0.1:${String(address.port)}`,
        received,
        close: async () => {
            server.close();
            await once(server, 'close');
        },
    };
}
