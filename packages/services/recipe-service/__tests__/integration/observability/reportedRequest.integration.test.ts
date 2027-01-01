/**
 * Integration — what a failed request puts into the error report and the transaction, from the real SDK with the
 * options of `instrument.ts`. Only the transport is replaced.
 */
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

import * as Sentry from '@sentry/nestjs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { captureReports, type CapturedReports } from '../../../src/__fixtures__/capturedReports.fixture.js';

// Made at run time: an error report carries source lines, so a value written here would be in it.
const BEARER = randomUUID();
const COOKIE = randomUUID();
const EDGE = randomUUID();
const AGENT = randomUUID();

describe('the reports of a failed request', () => {
    let reports: CapturedReports | undefined;
    const server = createServer((_request, response) => {
        Sentry.captureException(new Error('probe'));
        response.statusCode = 500;
        response.end();
    });

    beforeAll(async () => {
        const captured = await captureReports();

        reports = captured;
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

        const address = server.address();

        if (address === null || typeof address === 'string') {
            throw new Error('the server has no port');
        }

        // A cookie name with no special meaning to the SDK.
        await fetch(`http://127.0.0.1:${String(address.port)}/probe`, {
            headers: {
                authorization: `Bearer ${BEARER}`,
                cookie: `theme=${COOKIE}`,
                'x-commise-edge': EDGE,
                'user-agent': AGENT,
            },
        });
        await vi.waitFor(
            () => {
                expect(captured.events).not.toEqual([]);
                expect(captured.transactions).not.toEqual([]);
            },
            { timeout: 10_000 },
        );
    });

    afterAll(async () => {
        server.close();
        await reports?.close();
    });

    it.each(['events', 'transactions'] as const)('keep the user agent and no other sent value in %s', (kind) => {
        const texts = reports?.[kind] ?? [];
        const text = texts.join('\n');

        expect(texts).not.toEqual([]);

        for (const report of texts) {
            expect(JSON.parse(report)).toMatchObject({ request: { headers: { 'user-agent': AGENT } } });
        }

        expect(text).not.toContain(BEARER);
        expect(text).not.toContain(COOKIE);
        expect(text).not.toContain(EDGE);
    });
});
