/**
 * Integration — what a failed request puts into the error report and the transaction, from the real SDK with the
 * options of `instrument.ts`. Only the transport is replaced.
 */
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';

import * as Sentry from '@sentry/nestjs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { captureReports, type CapturedReports } from '../../../src/__fixtures__/capturedReports.fixture.js';

// Made at run time: an error report carries source lines, so a value written here would be in it.
const BEARER = randomUUID();
const COOKIE = randomUUID();
const AGENT = 'report-probe';

describe('the reports of a failed request', () => {
    let reports: CapturedReports;
    let server: Server;

    beforeAll(async () => {
        reports = await captureReports();
        server = createServer((_request, response) => {
            Sentry.captureException(new Error('probe'));
            response.statusCode = 500;
            response.end();
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

        const address = server.address();

        if (address === null || typeof address === 'string') {
            throw new Error('the server has no port');
        }

        // A cookie name with no special meaning to the SDK.
        await fetch(`http://127.0.0.1:${String(address.port)}/probe`, {
            headers: { authorization: `Bearer ${BEARER}`, cookie: `theme=${COOKIE}`, 'user-agent': AGENT },
        });
        await vi.waitFor(() => {
            expect(reports.events).not.toEqual([]);
            expect(reports.transactions).not.toEqual([]);
        });
    });

    afterAll(async () => {
        await reports.close();
        server.close();
    });

    it.each(['events', 'transactions'] as const)('keep the user agent and neither sent value in %s', (kind) => {
        const text = reports[kind].join('\n');

        expect(text).toContain(AGENT);
        expect(text).not.toContain(BEARER);
        expect(text).not.toContain(COOKIE);
    });
});
