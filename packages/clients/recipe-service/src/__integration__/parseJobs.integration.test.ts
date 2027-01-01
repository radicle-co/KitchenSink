/**
 * The parse-job resource against a REAL, booted in-process HTTP server, driven through the client's REAL
 * transport (`ky` over the platform `fetch`, no injected double).
 *
 * ## What only this tier can prove, and why it is not ceremony here
 *
 * The unit suite (`__tests__/client.parseJobs.test.ts`) asserts the URL the client BUILDS. It cannot assert
 * the URL a server RECEIVES, and this resource is the one in the package where those can differ: it is the
 * only endpoint whose path carries a NUMBER (`/lines/{lineIndex}`), it is the only one whose id is a real
 * UUID rather than a loose token, and it is the only one where a `202` — not a `200`/`201` — decides
 * whether the client parses the body or throws. Each of those has exactly one shape on the wire, and a
 * mocked `fetch` agrees with whatever the client did.
 *
 * The `PATCH` also proves the body actually STREAMS: `ky` serializes the JSON, and a mocked fetch never
 * exercises that path (the unit tier reads a cloned request, not a socket).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
    ImportQuotaExceededError,
    NotFoundError,
    ParseJobExpiredError,
    RecipeServiceClient,
    shouldRetryRecipeServiceFailure,
} from '../index.js';
import { resetContractSkewLatchForTests } from '../contractSkew.js';
import { FIXTURE_PARSE_JOB_UUID, makeCompleteParseJob, makeParseJob } from '../__fixtures__/parseJobs.js';
import { startServer } from './utils/testServer.js';
import type { TestServer } from './utils/testServer.js';

describe('parse jobs (integration, real HTTP server)', () => {
    let server: TestServer | undefined;

    beforeEach(() => {
        resetContractSkewLatchForTests();
    });

    afterEach(async () => {
        await server?.close();
        server = undefined;
    });

    /** A client over the real transport — no fetch double anywhere in this file. */
    function clientFor(booted: TestServer): RecipeServiceClient {
        return new RecipeServiceClient({ baseUrl: booted.baseUrl, token: 'tok' });
    }

    it('creates a job: the pasted text arrives as a streamed JSON body and the 202 view round-trips', async () => {
        const job = makeParseJob();
        server = await startServer([{ status: 202, json: job }]);

        const result = await clientFor(server).createParseJob({ text: '2 cups flour\n1 tsp salt' });

        expect(result).toEqual(job);
        expect(server.received).toHaveLength(1);
        expect(server.received[0]?.method).toBe('POST');
        expect(server.received[0]?.url).toBe('/api/v1/recipe-parse-jobs');
        expect(JSON.parse(server.received[0]?.body ?? '')).toEqual({ text: '2 cups flour\n1 tsp salt' });
    });

    it('reads a job at the UUID path the service routes — no escaping surprises on the socket', async () => {
        const job = makeCompleteParseJob();
        server = await startServer([{ status: 200, json: job }]);

        const result = await clientFor(server).getParseJob(FIXTURE_PARSE_JOB_UUID);

        expect(result).toEqual(job);
        expect(server.received[0]?.url).toBe(`/api/v1/recipe-parse-jobs/${FIXTURE_PARSE_JOB_UUID}`);
    });

    it('edits a line at the NUMERIC path segment the controller parses with ParseIntPipe', async () => {
        // ⛔ The one URL in this package that interpolates a number. A stringification that produced
        // `1e21`, `NaN`, or a `+`-escaped segment would be a 400 the unit tier cannot see, because a mocked
        // fetch reflects whatever string the client built.
        const job = makeParseJob();
        server = await startServer([{ status: 202, json: job }]);

        await clientFor(server).editParseJobLine(FIXTURE_PARSE_JOB_UUID, 17, { sourceLine: '1 tsp salt' });

        expect(server.received[0]?.method).toBe('PATCH');
        expect(server.received[0]?.url).toBe(`/api/v1/recipe-parse-jobs/${FIXTURE_PARSE_JOB_UUID}/lines/17`);
        expect(JSON.parse(server.received[0]?.body ?? '')).toEqual({ sourceLine: '1 tsp salt' });
    });

    it('retries at the job-scoped subresource', async () => {
        server = await startServer([{ status: 202, json: makeParseJob() }]);

        await clientFor(server).retryParseJob(FIXTURE_PARSE_JOB_UUID);

        expect(server.received[0]?.method).toBe('POST');
        expect(server.received[0]?.url).toBe(`/api/v1/recipe-parse-jobs/${FIXTURE_PARSE_JOB_UUID}/retry`);
        expect(server.received[0]?.body).toBe('');
    });

    it('maps a real 409 PARSE_JOB_EXPIRED response body to the typed expiry error', async () => {
        server = await startServer([
            { status: 409, json: { code: 'PARSE_JOB_EXPIRED', message: 'Parse job expired.' } },
        ]);

        await expect(clientFor(server).retryParseJob(FIXTURE_PARSE_JOB_UUID)).rejects.toBeInstanceOf(
            ParseJobExpiredError,
        );
    });

    it('⛔ maps a real 429 IMPORT_QUOTA_EXCEEDED to the typed quota error, sends ONE request, and refuses a retry', async () => {
        server = await startServer([
            {
                status: 429,
                json: {
                    code: 'IMPORT_QUOTA_EXCEEDED',
                    message: 'The daily import allowance is spent.',
                    details: { resetsAt: '2026-10-27T03:30:00.000Z' },
                },
            },
        ]);

        const failure = await clientFor(server)
            .createParseJob({ text: '2 cups flour' })
            .catch((thrown: unknown) => thrown);

        expect(failure).toBeInstanceOf(ImportQuotaExceededError);
        expect((failure as ImportQuotaExceededError).resetsAt).toBe('2026-10-27T03:30:00.000Z');
        // The transport itself does not replay a 429, and the retry POLICY must not ask it to: a spent allowance
        // stays spent for hours, so a backoff loop only hammers the server and the cook never sees the notice.
        expect(server.received).toHaveLength(1);
        expect(shouldRetryRecipeServiceFailure(failure)).toBe(false);
    });

    it('maps a real 404 PARSE_JOB_NOT_FOUND response body to NotFoundError', async () => {
        server = await startServer([
            { status: 404, json: { code: 'PARSE_JOB_NOT_FOUND', message: 'Parse job not found.' } },
        ]);

        await expect(clientFor(server).getParseJob(FIXTURE_PARSE_JOB_UUID)).rejects.toBeInstanceOf(NotFoundError);
    });

    it('refuses a 200 where the contract says 202 — the accepted status is part of the contract', async () => {
        // The three writes answer `202` because they re-open asynchronous work. A service that started
        // answering `200` has changed its meaning (the work is done, not accepted), and this client must
        // notice rather than silently treat one as the other.
        server = await startServer([{ status: 200, json: makeParseJob() }]);

        await expect(clientFor(server).createParseJob({ text: '2 cups flour' })).rejects.toThrow();
    });
});
