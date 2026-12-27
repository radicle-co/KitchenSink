/**
 * T134-test — unit tests for {@link ErasureService} over a mocked {@link ErasureJobsDal} and a mocked
 * {@link ErasureQueuePort}. No database, no SQS.
 *
 * Requirement → test map:
 *
 *   - **C-007 / T134 (enqueue)** — "queues job": a first request inserts a `queued` row and sends exactly
 *     one `{ ownerId, requestedAt }` message → `202 { jobId, status: 'queued' }`.
 *     → `describe('a first erasure request')`
 *   - **C-007 (idempotency, `queued`)** — a duplicate while a job is `queued` returns `202` with the
 *     **existing** job id and does NOT enqueue a second message.
 *     → `describe('a duplicate request while a job is in flight')`
 *   - **C-007 (idempotency, `running`)** — same, with `status: 'running'` surfaced.
 *     → `describe('a duplicate request while a job is in flight')`
 *   - **C-007 (already erased)** — after a `completed` job the endpoint is `410 ALREADY_ERASED`, and the
 *     check happens BEFORE any insert/enqueue.
 *     → `describe('a request after a completed job')`
 *   - **C-007 (retry after failure)** — after a `failed` job a fresh `queued` job is enqueued → `202`.
 *     → `describe('a request after a failed job')`
 *   - **C-007 (TOCTOU race)** — the partial unique index `idx_erasure_jobs_active_owner` is the
 *     enforcement point: a lost insert race is the idempotent path (`202` with the winner's id), never a
 *     `500`; and a job that terminates between the conflict and the re-read re-evaluates from the top.
 *     → `describe('the insert race on idx_erasure_jobs_active_owner')`
 *   - **FR-038 (owner scoping)** — every DAL/queue call is keyed on the caller's own `ownerId`.
 *     → asserted throughout
 *   - **T134 / U7 (confirmation phrase)** — REQUIRED: an absent, empty, or wrong phrase rejects with 400
 *     BEFORE any row is written or message sent.
 *     → `describe('the required confirmation phrase (U7)')`
 *   - **D7 / T136b (durability)** — the ROW is the durable record and the message is derived, so a failed
 *     enqueue must not fail the request nor roll the row back (the cron sweeper re-drains it).
 *     → `describe('a failed enqueue')`
 */
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import { BadRequestException, GoneException, HttpException, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ACCOUNT_ALREADY_ERASED_CODE } from '@kitchensink/recipe-core';

import type { ErasureJobsDal } from '../dal/erasureJobs.dal.js';
import type { ErasureQueuePort } from '../erasure.queue.js';
import { ErasureService, MAX_ERASURE_REQUEST_ATTEMPTS } from '../erasure.service.js';
import { ACCOUNT_ERASURE_CONFIRMATION_PHRASE, type ErasureRequestDto } from '../dto/erasure.dto.js';
import { makeActiveErasureJob } from '../__fixtures__/erasure.fixtures.js';
import { makeActingPrincipal } from '../../auth/__fixtures__/actingPrincipal.fixtures.js';

import type { ServicePrincipalErasureMetrics } from '../erasureMetrics.js';

type DalMock = { [K in keyof ErasureJobsDal]: Mock };
type QueueMock = { [K in keyof ErasureQueuePort]: Mock };
type MetricsMock = { [K in keyof ServicePrincipalErasureMetrics]: Mock };

const OWNER = 'owner-1';
/** A REAL principal on an enforcing stage — the production case, which containment must not move (ADR-0040). */
const OWNER_ACTOR = makeActingPrincipal(OWNER);
// The confirmation phrase is REQUIRED (U7). Every happy-path request must carry the exact phrase; tests
// that specifically exercise a missing/wrong phrase pass their own body.
const CONFIRMED = { confirmationPhrase: ACCOUNT_ERASURE_CONFIRMATION_PHRASE };
const NOW = '2026-07-16T12:00:00.000Z';
const NEW_JOB_ID = '00000000-0000-4000-8000-00000000new1';
const EXISTING_JOB_ID = '00000000-0000-4000-8000-000000000ex1';

/** A DAL mock defaulting to the happy path: nothing erased, insert wins, no in-flight job. */
function makeDal(): DalMock {
    return {
        hasCompletedJob: vi.fn().mockResolvedValue(false),
        insertQueuedJob: vi.fn().mockResolvedValue(NEW_JOB_ID),
        findActiveJob: vi.fn().mockResolvedValue(undefined),
        replaceChoiceOnWaitingJob: vi.fn().mockResolvedValue(EXISTING_JOB_ID),
    };
}

function makeQueue(): QueueMock {
    return { enqueue: vi.fn().mockResolvedValue(undefined) };
}

function makeMetrics(): MetricsMock {
    return { recordServicePrincipalErasure: vi.fn() };
}

function makeService(dal: DalMock, queue: QueueMock, metrics: MetricsMock): ErasureService {
    return new ErasureService(
        dal as unknown as ErasureJobsDal,
        queue as unknown as ErasureQueuePort,
        metrics as unknown as ServicePrincipalErasureMetrics,
    );
}

let dal: DalMock;
let queue: QueueMock;
let metrics: MetricsMock;
let service: ErasureService;

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW));
    dal = makeDal();
    queue = makeQueue();
    metrics = makeMetrics();
    service = makeService(dal, queue, metrics);
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('ADR-0040 — a contained test principal may not erase its account', () => {
    it('⛔ refuses with 403 TEST_PRINCIPAL_CONTAINED before the phrase is checked or anything is written', async () => {
        // No phrase at all: the refusal is about the PRINCIPAL, so it must not depend on what the body says.
        const error = await service
            .requestErasure(makeActingPrincipal(OWNER, { principalKind: 'test' }))
            .catch((caught: unknown) => caught);

        expect(error instanceof HttpException && error.getStatus()).toBe(403);
        expect(error instanceof HttpException && (error.getResponse() as { code: string }).code).toBe(
            'TEST_PRINCIPAL_CONTAINED',
        );
        expect(dal.hasCompletedJob).not.toHaveBeenCalled();
        expect(dal.insertQueuedJob).not.toHaveBeenCalled();
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('lets a test principal erase where containment is off (sandbox and pr-{N} — the Maestro erasure flow)', async () => {
        const result = await service.requestErasure(
            makeActingPrincipal(OWNER, { principalKind: 'test', containment: 'off' }),
            CONFIRMED,
        );

        expect(result).toEqual({ jobId: NEW_JOB_ID, status: 'queued' });
    });
});

describe('a first erasure request', () => {
    it('inserts a queued job for the caller and returns 202 with the new job id', async () => {
        const result = await service.requestErasure(OWNER_ACTOR, CONFIRMED);

        expect(dal.insertQueuedJob).toHaveBeenCalledExactlyOnceWith({
            ownerId: OWNER,
            publishRecipeIds: [],
            triggerSource: 'user',
            actor: OWNER,
        });
        expect(result).toEqual({ jobId: NEW_JOB_ID, status: 'queued' });
    });

    it('enqueues exactly one message carrying the owner and the request time', async () => {
        await service.requestErasure(OWNER_ACTOR, CONFIRMED);

        expect(queue.enqueue).toHaveBeenCalledExactlyOnceWith({
            kind: 'accountErasure',
            ownerId: OWNER,
            requestedAt: NOW,
            publishRecipeIds: [],
        });
    });

    it('persists the DONATE election on the durable row AND carries it on the message (U3b)', async () => {
        const publishRecipeIds = ['00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000d2'];

        await service.requestErasure(OWNER_ACTOR, { ...CONFIRMED, publishRecipeIds });

        // The row is the source of truth: the election is persisted there (the worker reads it back).
        expect(dal.insertQueuedJob).toHaveBeenCalledExactlyOnceWith({
            ownerId: OWNER,
            publishRecipeIds,
            triggerSource: 'user',
            actor: OWNER,
        });
        // The message carries it too, as an eager carrier — the sweeper reconstructs it from the row.
        expect(queue.enqueue).toHaveBeenCalledExactlyOnceWith({
            kind: 'accountErasure',
            ownerId: OWNER,
            requestedAt: NOW,
            publishRecipeIds,
        });
    });

    it('writes the durable row BEFORE enqueuing, so a lost message is always recoverable by the sweeper', async () => {
        const order: string[] = [];
        dal.insertQueuedJob.mockImplementation(() => {
            order.push('insert');

            return Promise.resolve(NEW_JOB_ID);
        });
        queue.enqueue.mockImplementation(() => {
            order.push('enqueue');

            return Promise.resolve();
        });

        await service.requestErasure(OWNER_ACTOR, CONFIRMED);

        expect(order).toEqual(['insert', 'enqueue']);
    });
});

describe('a duplicate request while a job is in flight', () => {
    it('returns 202 with the EXISTING queued job id and does not enqueue a second message', async () => {
        // The partial unique index rejects the second insert; the DAL surfaces that as `undefined`.
        dal.insertQueuedJob.mockResolvedValue(undefined);
        dal.findActiveJob.mockResolvedValue(makeActiveErasureJob({ id: EXISTING_JOB_ID, status: 'queued' }));

        const result = await service.requestErasure(OWNER_ACTOR, CONFIRMED);

        expect(result).toEqual({ jobId: EXISTING_JOB_ID, status: 'queued' });
        expect(result.jobId).not.toBe(NEW_JOB_ID);
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('surfaces a running job as status "running" with its existing id', async () => {
        dal.insertQueuedJob.mockResolvedValue(undefined);
        dal.findActiveJob.mockResolvedValue(makeActiveErasureJob({ id: EXISTING_JOB_ID, status: 'running' }));

        const result = await service.requestErasure(OWNER_ACTOR, CONFIRMED);

        expect(result).toEqual({ jobId: EXISTING_JOB_ID, status: 'running' });
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('looks the in-flight job up under the caller own owner id', async () => {
        dal.insertQueuedJob.mockResolvedValue(undefined);
        dal.findActiveJob.mockResolvedValue(makeActiveErasureJob());

        await service.requestErasure(OWNER_ACTOR, CONFIRMED);

        expect(dal.findActiveJob).toHaveBeenCalledExactlyOnceWith(OWNER);
    });
});

describe('a cook’s request that meets a job in flight', () => {
    const publishRecipeIds = ['00000000-0000-4000-8000-0000000000d1'];
    const active = makeActiveErasureJob({ id: EXISTING_JOB_ID, status: 'running' });

    beforeEach(() => {
        dal.insertQueuedJob.mockResolvedValue(undefined);
    });

    it('puts the new choice on it, returns that job and sends no message', async () => {
        dal.findActiveJob.mockResolvedValue(active);

        await expect(service.requestErasure(OWNER_ACTOR, { ...CONFIRMED, publishRecipeIds })).resolves.toEqual({
            jobId: EXISTING_JOB_ID,
            status: 'running',
        });
        expect(dal.replaceChoiceOnWaitingJob).toHaveBeenCalledExactlyOnceWith(OWNER, publishRecipeIds);
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('returns the job as it is when its row step has already run', async () => {
        dal.replaceChoiceOnWaitingJob.mockResolvedValue(undefined);
        dal.findActiveJob
            .mockResolvedValueOnce(active)
            .mockResolvedValue(makeActiveErasureJob({ id: EXISTING_JOB_ID, status: 'running', rowStepRan: true }));

        await expect(service.requestErasure(OWNER_ACTOR, CONFIRMED)).resolves.toEqual({
            jobId: EXISTING_JOB_ID,
            status: 'running',
        });
        expect(dal.insertQueuedJob).toHaveBeenCalledTimes(1);
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('puts the choice on the job that a second look finds still waiting, and names that job', async () => {
        vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
        dal.findActiveJob.mockResolvedValue(active);
        dal.replaceChoiceOnWaitingJob.mockResolvedValueOnce(undefined).mockResolvedValue(NEW_JOB_ID);

        await expect(service.requestErasure(OWNER_ACTOR, { ...CONFIRMED, publishRecipeIds })).resolves.toMatchObject({
            jobId: NEW_JOB_ID,
        });
        expect(dal.replaceChoiceOnWaitingJob).toHaveBeenCalledTimes(2);
    });

    it('makes a new job when the one it met has ended, so an accepted request never loses its choice', async () => {
        vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
        dal.replaceChoiceOnWaitingJob.mockResolvedValue(undefined);
        dal.findActiveJob.mockResolvedValueOnce(active).mockResolvedValue(undefined);
        dal.insertQueuedJob.mockResolvedValueOnce(undefined).mockResolvedValue(NEW_JOB_ID);

        await expect(service.requestErasure(OWNER_ACTOR, { ...CONFIRMED, publishRecipeIds })).resolves.toEqual({
            jobId: NEW_JOB_ID,
            status: 'queued',
        });
        expect(queue.enqueue).toHaveBeenCalledTimes(1);
    });
});

describe('a request after a completed job', () => {
    it('rejects with 410 ALREADY_ERASED', async () => {
        dal.hasCompletedJob.mockResolvedValue(true);

        const error = await service.requestErasure(OWNER_ACTOR, CONFIRMED).catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(GoneException);
        expect((error as GoneException).getStatus()).toBe(410);
        expect((error as GoneException).getResponse()).toEqual({
            code: ACCOUNT_ALREADY_ERASED_CODE,
            message: 'Account has already been erased',
        });
    });

    it('never writes a row or enqueues a message for an already-erased account', async () => {
        dal.hasCompletedJob.mockResolvedValue(true);

        await service.requestErasure(OWNER_ACTOR, CONFIRMED).catch(() => undefined);

        expect(dal.insertQueuedJob).not.toHaveBeenCalled();
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('checks the completed state for the caller own owner id', async () => {
        dal.hasCompletedJob.mockResolvedValue(true);

        await service.requestErasure(OWNER_ACTOR, CONFIRMED).catch(() => undefined);

        expect(dal.hasCompletedJob).toHaveBeenCalledExactlyOnceWith(OWNER);
    });
});

describe('a request after a failed job', () => {
    it('enqueues a FRESH queued job and returns 202 with the new id', async () => {
        // A `failed` row is outside the partial index's predicate, so the insert wins outright.
        dal.hasCompletedJob.mockResolvedValue(false);
        dal.insertQueuedJob.mockResolvedValue(NEW_JOB_ID);

        const result = await service.requestErasure(OWNER_ACTOR, CONFIRMED);

        expect(result).toEqual({ jobId: NEW_JOB_ID, status: 'queued' });
        expect(queue.enqueue).toHaveBeenCalledExactlyOnceWith({
            kind: 'accountErasure',
            ownerId: OWNER,
            requestedAt: NOW,
            publishRecipeIds: [],
        });
    });
});

describe('the insert race on idx_erasure_jobs_active_owner', () => {
    beforeEach(() => {
        // The retry path logs a debug line per re-evaluation; keep it out of the suite output.
        vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    });

    it('returns 202 with the winner job id rather than surfacing the unique violation as a 500', async () => {
        dal.insertQueuedJob.mockResolvedValue(undefined);
        dal.findActiveJob.mockResolvedValue(makeActiveErasureJob({ id: EXISTING_JOB_ID, status: 'queued' }));

        await expect(service.requestErasure(OWNER_ACTOR, CONFIRMED)).resolves.toEqual({
            jobId: EXISTING_JOB_ID,
            status: 'queued',
        });
    });

    it('re-evaluates when the in-flight job COMPLETES between the conflict and the re-read (→ 410)', async () => {
        dal.hasCompletedJob.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
        dal.insertQueuedJob.mockResolvedValueOnce(undefined);
        dal.findActiveJob.mockResolvedValueOnce(undefined);

        const error = await service.requestErasure(OWNER_ACTOR, CONFIRMED).catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(GoneException);
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('re-evaluates when the in-flight job FAILS between the conflict and the re-read (→ fresh 202)', async () => {
        dal.hasCompletedJob.mockResolvedValue(false);
        dal.insertQueuedJob.mockResolvedValueOnce(undefined).mockResolvedValueOnce(NEW_JOB_ID);
        dal.findActiveJob.mockResolvedValueOnce(undefined);

        const result = await service.requestErasure(OWNER_ACTOR, CONFIRMED);

        expect(result).toEqual({ jobId: NEW_JOB_ID, status: 'queued' });
        expect(dal.insertQueuedJob).toHaveBeenCalledTimes(2);
        expect(queue.enqueue).toHaveBeenCalledExactlyOnceWith({
            kind: 'accountErasure',
            ownerId: OWNER,
            requestedAt: NOW,
            publishRecipeIds: [],
        });
    });

    it('gives up with a retryable 503 rather than looping forever when the race never settles', async () => {
        dal.hasCompletedJob.mockResolvedValue(false);
        dal.insertQueuedJob.mockResolvedValue(undefined);
        dal.findActiveJob.mockResolvedValue(undefined);

        const error = await service.requestErasure(OWNER_ACTOR, CONFIRMED).catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(ServiceUnavailableException);
        expect(dal.insertQueuedJob).toHaveBeenCalledTimes(MAX_ERASURE_REQUEST_ATTEMPTS);
        expect(queue.enqueue).not.toHaveBeenCalled();
    });
});

describe('the required confirmation phrase (U7)', () => {
    it('REJECTS with 400 when the body is absent entirely — the phrase is required, no intent gate is fatal', async () => {
        // The most dangerous no-op: a request with no body at all cannot slip past the intent gate and
        // trigger irreversible erasure. The service enforces it directly (a request with no body bypasses
        // the DTO pipe), so nothing is written or enqueued.
        const error = await service.requestErasure(OWNER_ACTOR).catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(BadRequestException);
        expect(dal.insertQueuedJob).not.toHaveBeenCalled();
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('REJECTS with 400 when the body carries no phrase', async () => {
        await expect(service.requestErasure(OWNER_ACTOR, {} as ErasureRequestDto)).rejects.toBeInstanceOf(
            BadRequestException,
        );
        expect(dal.insertQueuedJob).not.toHaveBeenCalled();
    });

    it('proceeds when the provided phrase matches', async () => {
        await expect(
            service.requestErasure(OWNER_ACTOR, { confirmationPhrase: ACCOUNT_ERASURE_CONFIRMATION_PHRASE }),
        ).resolves.toMatchObject({ status: 'queued' });
    });

    it('tolerates surrounding whitespace on an otherwise exact phrase', async () => {
        await expect(
            service.requestErasure(OWNER_ACTOR, { confirmationPhrase: `  ${ACCOUNT_ERASURE_CONFIRMATION_PHRASE}\n` }),
        ).resolves.toMatchObject({ status: 'queued' });
    });

    it('rejects a wrong phrase with 400 BEFORE writing a row or enqueuing', async () => {
        const error = await service
            .requestErasure(OWNER_ACTOR, { confirmationPhrase: 'delete everything' })
            .catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(BadRequestException);
        expect(dal.hasCompletedJob).not.toHaveBeenCalled();
        expect(dal.insertQueuedJob).not.toHaveBeenCalled();
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('rejects a case-mismatched phrase — confirmation of an irreversible action is exact', async () => {
        await expect(
            service.requestErasure(OWNER_ACTOR, { confirmationPhrase: 'erase my data' }),
        ).rejects.toBeInstanceOf(BadRequestException);
        expect(dal.insertQueuedJob).not.toHaveBeenCalled();
    });

    it('rejects an empty-string phrase rather than treating it as "not provided"', async () => {
        await expect(service.requestErasure(OWNER_ACTOR, { confirmationPhrase: '' })).rejects.toBeInstanceOf(
            BadRequestException,
        );
        expect(dal.insertQueuedJob).not.toHaveBeenCalled();
    });

    it('does not leak the expected phrase in the rejection message', async () => {
        const error = await service
            .requestErasure(OWNER_ACTOR, { confirmationPhrase: 'nope' })
            .catch((caught: unknown) => caught);

        expect(JSON.stringify((error as BadRequestException).getResponse())).not.toContain(
            ACCOUNT_ERASURE_CONFIRMATION_PHRASE,
        );
    });
});

describe('a failed enqueue', () => {
    let logged: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        // Silences Nest's logger in the suite output AND pins the operational signal: swallowing the
        // failure is only defensible because it is still reported somewhere an operator can see it.
        logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        queue.enqueue.mockRejectedValue(new Error('SQS unavailable'));
    });

    it('still returns 202 — the row is the durable record and the sweeper re-drains it', async () => {
        await expect(service.requestErasure(OWNER_ACTOR, CONFIRMED)).resolves.toEqual({
            jobId: NEW_JOB_ID,
            status: 'queued',
        });
    });

    it('keeps the queued row written (it is never rolled back on an enqueue failure)', async () => {
        await service.requestErasure(OWNER_ACTOR, CONFIRMED);

        expect(dal.insertQueuedJob).toHaveBeenCalledExactlyOnceWith({
            ownerId: OWNER,
            publishRecipeIds: [],
            triggerSource: 'user',
            actor: OWNER,
        });
    });

    it('reports the failure to the operator, naming the job left for the sweeper', async () => {
        await service.requestErasure(OWNER_ACTOR, CONFIRMED);

        expect(logged).toHaveBeenCalledOnce();
        expect(String(logged.mock.calls[0]?.[0])).toContain(NEW_JOB_ID);
    });

    it('does not leak the SQS failure detail to the caller', async () => {
        queue.enqueue.mockRejectedValue(new Error('SQS unavailable: secret-queue-arn'));

        const result = await service.requestErasure(OWNER_ACTOR, CONFIRMED);

        expect(JSON.stringify(result)).not.toContain('secret-queue-arn');
    });
});
