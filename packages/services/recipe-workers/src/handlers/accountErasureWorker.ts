import { randomBytes } from 'node:crypto';

import type { SQSHandler, SQSRecord } from 'aws-lambda';

import { DeleteObjectsCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import {
    PRIVATE_ONLY_SOURCE_KEYS_JSON,
    erasureQueueMessageKind,
    ownerIdPrefix,
    ownerMediaPrefix,
    pseudonymizedAuthorHandle,
    type MediaKey,
    type AccountErasureMessage,
    type CdnInvalidationPort,
    type TestPrincipalResetMessage,
} from '@kitchensink/recipe-core';
import { DrizzleQueryError, sql } from 'drizzle-orm';
import { isValid as isValidUlid } from 'ulidx';

import { requireEnv } from '../common/config.js';
import { createCloudFrontInvalidation, distributionIdFromEnv } from '../common/cdnInvalidation.js';
import { getRecipeDb } from '../common/db.js';
import { initObservability, withObservability } from '../common/observability.js';
import { logger } from '../common/logger.js';
import {
    cdnMediaPaths,
    erasedObjectPrefixes,
    ownerMediaKeyOf,
    removedRecipesOf,
    type ErasurePlan,
    type ErasureRecord,
    type RemovedPrefix,
    type RemovedRecipe,
} from '../common/removedRecipeObjects.js';
import { withoutS3Text } from '../common/s3Refusal.js';

/**
 * SQS-triggered account-erasure worker (GDPR right-to-erasure, C-007 / D7 / CR-002). VPC-attached DB
 * consumer.
 *
 * **This is a SCOPED erasure, not a whole-owner wipe (CR-002 / U3).** A user may keep community content:
 * a recipe is in the REMOVED SET when any of these is true: it is private (`visibility='private'`), it is a draft
 * (`status='draft'`, whatever its visibility; both columns are a security boundary), it is held from readers
 * (ADR-0105), or the cook deleted it. Every other recipe is **truly-public** and SURVIVES, pseudonymized. The owner may
 * also **donate** specific owner-only recipes via a per-recipe election (`account_erasure_jobs.publish_recipe_ids`):
 * those are flipped to public+published FIRST and then survive too. So this path removes only the removed set (+ its
 * media), all the owner's collections, and their ratings on others' recipes — and pseudonymizes what it keeps. See
 * {@link eraseRecipeRows} + Specification B.
 *
 * This is the ONLY MODULE permitted to issue `DELETE FROM recipes` — every other "delete" in the system sets
 * `deleted_at` instead — and correspondingly the only module exempt from the `activeRecipes()` /
 * `no-raw-recipes-select` read-path rule (data-model.md §Hard purge). Exactly two functions here use that
 * exemption: {@link eraseRecipeRows} (GDPR erasure — SCOPED, keeps truly-public recipes pseudonymized) and
 * {@link purgeTestPrincipalRows} (ADR-0040's test-principal reset — TOTAL, keeps nothing). The reset lives in this
 * module, and rides this worker's queue, precisely BECAUSE a hard purge must read past tombstones and delete what
 * the read-path rule hides: a second module holding that exemption would be a second place a hard delete could
 * drift from the cascade graph and the FK-ordering rules recorded below, where one module keeps them in one place.
 * See {@link eraseRecipeRows} for why the exemption is load-bearing rather than a convenience.
 *
 * **What "done" means here.** A right-to-erasure request is a legal statement, so the failure this
 * worker is designed against is not a crash — it is a *false success*. Every ordering choice below
 * exists so a `completed` job row can only ever mean the data is really gone, and so any interruption
 * leaves work still owed rather than work falsely reported:
 *
 *   1. Claim the job (`queued`/`running` → `running`) BEFORE any destructive work, so an attempt that
 *      dies mid-erasure is still counted.
 *   2. Delete the DB rows in ONE transaction — the reachable copy of the personal data goes first — after
 *      flipping donated recipes to public+published, so what remains owner-only is exactly what to remove.
 *   3. Sweep the removed recipes' media, per removed recipe, in the media bucket then the archive bucket —
 *      NOT the whole owner prefix, which would delete a surviving public recipe's photos. ALL real data
 *      deletion, across both systems the owner's PII lives in, completes before anything CDN-related runs.
 *   4. Only THEN purge the CloudFront edge cache (best-effort hygiene, never a deletion step — see the
 *      ordering note on the `cdn.invalidate` call in {@link processRecord}).
 *   5. Only then mark the job `completed`.
 *
 * **Crash-convergence with a SCOPED sweep.** The old sweep was driven by the owner *prefix*, independent
 * of any row, so a crash between the row delete (2) and the object sweep (3) still converged. A scoped,
 * per-removed-recipe sweep loses that: the recipe ids come from `recipes`, and after (2) those rows are
 * gone, so a replay could no longer learn which recipes' objects to sweep. So the removed ids are added to
 * `account_erasure_jobs.removed_recipe_ids` inside the very transaction that deletes the rows (2). Every run reads the
 * lists of ALL of the cook's jobs after that commit ({@link readErasurePlan}), so a later job also sweeps what an
 * earlier one could not, and `completed` requires all of them swept ({@link markErasureJobCompleted}).
 * (data-model.md's original S3-first order was forced by exactly this row-enumerated-keys constraint; we
 * keep rows-first by persisting the ids instead of inverting the order.)
 *
 * **Failure is never terminal here.** See {@link recordErasureJobError} — the single most consequential
 * decision in this file.
 *
 * **Two kinds of work, one queue (ADR-0040).** Each record is dispatched on `erasureQueueMessageKind` — a body with
 * no `kind` is an erasure (every pre-ADR-0040 message), `testPrincipalReset` is the reset, and ANY other value fails
 * the delivery. The reset keeps the erasure path's "no false success" ordering — claim before destroying, row-level
 * interlock, rows then both buckets then the CDN, `completed` last, errors recorded non-terminally — and differs in
 * two deliberate ways: it sweeps the WHOLE owner prefix (nothing is kept, so there is no per-recipe scoping to
 * preserve), and a redelivery that finds no ACTIVE job is acknowledged without purging (see
 * {@link resetTestPrincipal} for why an erasure's idempotent replay would be destructive there).
 */

/**
 * The message contract — re-exported from `@kitchensink/recipe-core` rather than declared here, and kept
 * exported because this module's tests and callers already address it here.
 *
 * It moved out for the same reason {@link ownerIdPrefix} did: it now has a PRODUCER in another package
 * (`recipe-service`'s `ErasureService` enqueues on `POST /api/v1/account/erasure`) as well as this consumer,
 * and a wire contract that each side declares its own copy of is a contract that drifts. One definition,
 * imported by both.
 *
 * It carries no `jobId`, deliberately: `idx_erasure_jobs_active_owner` makes "the active job for this
 * owner" unique in the database, so {@link claimErasureJob} can resolve it from `ownerId` alone.
 */
export type { AccountErasureMessage };

// ⛔ The refusals live in `accountErasureWorker.errors.ts` and are RE-EXPORTED here, so every existing
// importer keeps working. They moved because adding `MisroutedErasureMessageError` made this file export two
// classes, which `oneFileOneThing` refuses (`CODING_STANDARDS` §1) — the handler is the one thing this file
// does. Re-exported rather than relocated silently: the guards are part of this module's public contract.
export {
    ErasureJobNotActiveError,
    InvalidErasureMessageError,
    MisroutedErasureMessageError,
    isErasureJobNotActiveError,
    isInvalidErasureMessageError,
    isMisroutedErasureMessageError,
} from './accountErasureWorker.errors.js';

// ⚠️ IMPORTED as well as re-exported, and the two are not interchangeable: a re-export makes a symbol
// available to this module's IMPORTERS, not to this module's own body, which throws them.
import {
    ErasureJobNotActiveError,
    InvalidErasureMessageError,
    MisroutedErasureMessageError,
    isErasureJobNotActiveError,
} from './accountErasureWorker.errors.js';

/**
 * The claimed `account_erasure_jobs` row this invocation is accountable for.
 *
 * A `type` rather than an `interface` so it carries the implicit index signature Drizzle's
 * `execute<T>` requires of a row shape — the same reason `version-archive-worker` declares its row
 * types this way.
 */
export type ErasureJobClaim = {
    readonly id: string;
};

/** Max characters persisted to `account_erasure_jobs.last_error` (the column is unbounded TEXT). */
const MAX_LAST_ERROR_LENGTH = 1000;

const s3 = new S3Client({});

/**
 * A fresh `erased_` token (`erased_` and 32 hex characters), derived from nothing, that stands in for one account's id.
 *
 * @sideEffect Reads the system's random source.
 */
const erasedAccountToken = (): string => `erased_${randomBytes(16).toString('hex')}`;

/**
 * Strict owner-id guard for the untrusted MESSAGE boundary: the id must be a valid ULID — the exact format
 * identity mints (via `ulidx`). Because this id feeds both the S3 prefix and the SQL predicate on the most
 * destructive path in the system, the boundary refuses anything malformed (path fragments, slugs, wrong
 * length, non-Crockford chars) before it can reach the sweep. Library-first: reuses `ulidx`'s own validator
 * rather than a hand-rolled regex, so it stays in lockstep with how the ids are generated.
 */
const isAppUserUlid = (value: unknown): value is string => typeof value === 'string' && isValidUlid(value);

/**
 * Parse and shape an SQS record body into a typed erasure message.
 *
 * `ownerId` is validated rather than cast, because a blank or missing owner is this worker's worst
 * input: it is not a crash, it is a SILENT FALSE ERASURE. `ownerIdPrefix('')` is `recipes//`, which
 * prefix-matches no real key, and `DELETE … WHERE owner_id = ''` matches no row — so an unvalidated
 * blank owner would sweep nothing, delete nothing, and mark the job `completed`, leaving the row
 * asserting that a user's data was erased when nothing was touched. Rejecting here keeps `completed`
 * honest. (The blast radius is contained either way: the trailing slash in `ownerIdPrefix` stops a
 * blank owner from widening into a bucket-wide prefix.)
 *
 * `requestedAt` is deliberately NOT validated: it is observational — logged, never acted on — so a guard
 * would buy no safety while rejecting messages this worker could otherwise honour.
 *
 * The DONATE election (`publishRecipeIds`, CR-002 / U3b) is parsed TOLERANTLY — a valid string array is
 * carried through, anything else (absent, null, non-array, wrong element types) collapses to `undefined`
 * rather than throwing. This is deliberate on two counts: the rollout is consumer-tolerant (a message
 * that predates the field must be honoured), and the field is not safety-critical HERE because the worker
 * takes the authoritative election from the durable job ROWS ({@link takeDonationChoice}), not from the message. So a
 * malformed election on the wire changes nothing.
 *
 * @param record - The raw SQS record.
 * @returns The typed message.
 * @throws {SyntaxError} When the body is not JSON — a poison message must surface, not be acked.
 * @throws {InvalidErasureMessageError} When `ownerId` is absent, blank, or not a string.
 */
export const parseErasureMessage = (record: SQSRecord): AccountErasureMessage =>
    readAccountErasureMessage(JSON.parse(record.body));

/**
 * Shape an already-parsed body into a typed erasure message — {@link parseErasureMessage} without the JSON step, so
 * the dispatcher parses each record ONCE. Same contract, same refusals.
 *
 * @param parsed - The parsed JSON body of one SQS record.
 * @returns The typed message. Pure.
 * @throws {InvalidErasureMessageError} When `ownerId` is not a valid ULID.
 */
const readAccountErasureMessage = (parsed: unknown): AccountErasureMessage => {
    const body = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Partial<AccountErasureMessage>;

    if (!isAppUserUlid(body.ownerId)) {
        throw new InvalidErasureMessageError(`ownerId must be a valid ULID, received ${JSON.stringify(body.ownerId)}`);
    }

    const publishRecipeIds = Array.isArray(body.publishRecipeIds)
        ? body.publishRecipeIds.filter((id): id is string => typeof id === 'string')
        : undefined;

    return {
        ownerId: body.ownerId,
        requestedAt: String(body.requestedAt),
        ...(publishRecipeIds !== undefined ? { publishRecipeIds } : {}),
    };
};

/**
 * Shape an already-parsed body into a typed test-principal reset message (ADR-0040).
 *
 * The owner is validated EXACTLY as {@link readAccountErasureMessage} validates it, and for a sharper reason: the reset
 * sweeps the principal's WHOLE owner prefix, so a malformed id is the one input that could widen that prefix. The
 * caller has already established the kind; this re-states it on the returned value rather than trusting the cast.
 *
 * @param parsed - The parsed JSON body of one SQS record whose kind is `testPrincipalReset`.
 * @returns The typed message. Pure.
 * @throws {InvalidErasureMessageError} When `ownerId` is not a valid ULID.
 */
const readTestPrincipalResetMessage = (parsed: unknown): TestPrincipalResetMessage => {
    const body = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Partial<TestPrincipalResetMessage>;

    if (!isAppUserUlid(body.ownerId)) {
        throw new InvalidErasureMessageError(`ownerId must be a valid ULID, received ${JSON.stringify(body.ownerId)}`);
    }

    return { kind: 'testPrincipalReset', ownerId: body.ownerId, requestedAt: String(body.requestedAt) };
};

/**
 * S3 key prefix under which all of an owner's recipe media lives — re-exported from the shared
 * `recipeObjectKeys` scheme (ARCH-BE-3) rather than rebuilt here, and kept exported because this
 * module's tests and callers already address it here.
 *
 * This worker's sweep is only complete if every writer puts its objects under this exact prefix, so the
 * prefix and the keys written against it must come from ONE definition. `verticals-8` is what happens
 * when they don't: an owner-less key escaped the sweep and survived a right-to-erasure request. The
 * containment invariant is tested in `@kitchensink/recipe-core`.
 */
export { ownerIdPrefix };

/**
 * Claim the owner's outstanding erasure job, marking it `running` and counting the attempt.
 *
 * Resolved by `owner_id` rather than by a job id carried on the message, because the database already
 * guarantees the answer is unique: `idx_erasure_jobs_active_owner` is a UNIQUE partial index over
 * `owner_id WHERE status IN ('queued','running')`, so "the active job for this owner" matches at most
 * one row. That is why {@link AccountErasureMessage} needs no `jobId`, and why the message's `ownerId`
 * and the job row can never disagree — the row is found BY that owner id.
 *
 * Claiming `running` as well as `queued` is what lets an SQS redelivery *resume* a job instead of
 * finding it unclaimable and no-oping. `attempts` increments on the claim, not on success, because the
 * attempt worth counting is precisely the one that dies before it can report anything.
 *
 * @param db - The recipe database handle.
 * @param ownerId - The owner being erased.
 * @returns The claimed job, or `undefined` when the owner has no active job. That alone does not say whether anything is
 *   still owed; see {@link processRecord}.
 * @sideEffect Updates `account_erasure_jobs`.
 */
export const claimErasureJob = async (
    db: NodePgDatabase<Record<string, never>>,
    ownerId: string,
): Promise<ErasureJobClaim | undefined> => {
    const result = await db.execute<ErasureJobClaim>(sql`
        UPDATE account_erasure_jobs
        SET status = 'running', attempts = attempts + 1, updated_at = now()
        WHERE owner_id = ${ownerId} AND status IN ('queued', 'running')
        RETURNING id
    `);

    return result.rows[0];
};

/**
 * Does THIS database hold any `account_erasure_jobs` row for the owner, in any status?
 *
 * The bookkeeping interlock of a delivery that claimed nothing. A row in another status (a completed or failed
 * **replay**) and no row at all (a **misrouted** message — e.g. a sandbox erasure drained by a `pr-{N}` worker, which the
 * per-stage queue topology is supposed to prevent but must not be the SOLE guard) are different failures, and neither may
 * destroy anything: only a claimed job authorizes destructive work.
 *
 * @param db - The recipe database handle.
 * @param ownerId - The owner the message wants erased.
 * @returns True when a row for the owner exists in this database.
 * @sideEffect Reads `account_erasure_jobs`.
 */
export const erasureJobExistsForOwner = async (
    db: NodePgDatabase<Record<string, never>>,
    ownerId: string,
): Promise<boolean> => {
    const result = await db.execute(sql`
        SELECT 1 FROM account_erasure_jobs WHERE owner_id = ${ownerId} LIMIT 1
    `);

    return result.rows.length > 0;
};

/** Every erasure job of a cook, and the cook's media key as stored. */
export interface ErasureRecords {
    readonly jobs: readonly ErasureRecord[];
    readonly ownerKey: string | null;
}

/**
 * What every erasure of this cook deleted: the saved ids and media keys of all their jobs, whatever each job's state.
 * A list holds only ids of rows that a committed erasure deleted, so a recipe the cook keeps is never in one.
 *
 * ⛔ Read AFTER the row transaction commits, so the lists hold this run's own ids. A run beside this one can commit after
 * this read; {@link markErasureJobCompleted} then refuses to complete. It reads each job's whole map and never picks
 * single values with `->`, which gives NULL both for a null entry and for no entry.
 *
 * @param db - The recipe database handle.
 * @param ownerId - The owner being erased.
 * @returns The jobs' records and the cook's media key.
 * @sideEffect Reads `account_erasure_jobs` and `owner_media_keys`.
 */
export const readErasureRecords = async (db: NodePgDatabase, ownerId: string): Promise<ErasureRecords> => {
    const result = await db.execute<{
        removed_recipe_ids: string[] | null;
        removed_media_keys: Record<string, unknown> | null;
        owner_media_key: string | null;
    }>(sql`
        SELECT job.removed_recipe_ids, job.removed_media_keys, cook.media_key AS owner_media_key
        FROM account_erasure_jobs AS job
        LEFT JOIN owner_media_keys AS cook ON cook.owner_id = job.owner_id
        WHERE job.owner_id = ${ownerId}
    `);

    return {
        jobs: result.rows.map((row) => ({
            removedRecipeIds: row.removed_recipe_ids,
            removedMediaKeys: row.removed_media_keys,
        })),
        ownerKey: result.rows[0]?.owner_media_key ?? null,
    };
};

/**
 * What to sweep and purge for an erased cook: the removed recipes, each one's prefixes, and the CDN paths over their
 * media. It throws before any object is touched when the cook's records cannot say where the objects are.
 *
 * @param db - The recipe database handle.
 * @param ownerId - The erased owner.
 * @returns The whole plan, made before the first storage call.
 * @sideEffect Reads `account_erasure_jobs` and `owner_media_keys`.
 */
export const readErasurePlan = async (db: NodePgDatabase, ownerId: string): Promise<ErasurePlan> => {
    const { jobs, ownerKey } = await readErasureRecords(db, ownerId);
    const removed = removedRecipesOf(ownerId, jobs);

    return {
        removed,
        recipes: removed.map((recipe) => ({
            recipeId: recipe.recipeId,
            prefixes: erasedObjectPrefixes(ownerId, ownerKey, [recipe]),
        })),
        cdnPaths: cdnMediaPaths(ownerId, ownerKey),
    };
};

/**
 * Has any erasure of this owner finished? A message that claims no job is done only then.
 *
 * @param db - The recipe database handle.
 * @param ownerId - The owner the message wants erased.
 * @returns True when a `completed` job row exists.
 * @sideEffect Reads `account_erasure_jobs`.
 */
export const hasCompletedErasureJob = async (db: NodePgDatabase, ownerId: string): Promise<boolean> => {
    const result = await db.execute(sql`
        SELECT 1 FROM account_erasure_jobs WHERE owner_id = ${ownerId} AND status = 'completed' LIMIT 1
    `);

    return result.rows.length > 0;
};

/**
 * Mark a claimed job `completed` — the terminal, legally-meaningful state — and say on the row what was swept.
 *
 * The statement's own WHERE is the guard. A job whose list holds an id this run did not sweep stays as it is, so the
 * retry sweeps it. A `failed` job is never turned `completed`: the cook may have a newer active job by then. A job that
 * is already `completed` still matches, because two runs that both finish are normal. The full swept list lands in the same
 * statement, so the hourly orphan clean-up covers every recipe.
 *
 * Clears `last_error` so a job that failed once and then succeeded does not carry the old attempt's error.
 *
 * @param db - The recipe database handle.
 * @param jobId - The claimed job's id.
 * @param swept - The recipes whose objects this run removed, with their media keys.
 * @param ownerId - The owner being erased, for the refusal.
 * @throws {ErasureJobNotActiveError} When the job was not completed.
 * @sideEffect Updates `account_erasure_jobs`.
 */
export const markErasureJobCompleted = async (
    db: NodePgDatabase<Record<string, never>>,
    jobId: string,
    swept: readonly RemovedRecipe[],
    ownerId: string,
): Promise<void> => {
    const ids = JSON.stringify(swept.map((recipe) => recipe.recipeId));
    const keys = JSON.stringify(Object.fromEntries(swept.map((recipe) => [recipe.recipeId, recipe.mediaKey])));
    const result = await db.execute(sql`
        UPDATE account_erasure_jobs
        SET status = 'completed', removed_recipe_ids = ${ids}::jsonb, removed_media_keys = ${keys}::jsonb,
            last_error = NULL, updated_at = now()
        WHERE id = ${jobId}
          AND status <> 'failed'
          AND COALESCE(removed_recipe_ids, '[]'::jsonb) <@ ${ids}::jsonb
        RETURNING id
    `);

    if (result.rows.length === 0) {
        throw new ErasureJobNotActiveError(ownerId, 'completion');
    }
};

/**
 * Annotate a job with the reason its latest attempt failed — WITHOUT making it terminal.
 *
 * **This is the crux of the worker, so the reasoning is recorded in full.** The obvious design is
 * "catch the error and set `status = 'failed'`". It is wrong twice over:
 *
 *   1. *It abandons a legal request.* T136b's cron sweeper re-drains jobs stuck in `queued`/`running`.
 *      A job marked `failed` drops out of that set, so nothing retries it — the erasure silently stalls
 *      until the user happens to ask again. Erasure has to converge on its own.
 *   2. *It can crash the retry.* `failed` frees `idx_erasure_jobs_active_owner`, so a re-POST inserts a
 *      second, `queued` job for the owner. When SQS then redelivers the original message, flipping the
 *      old row back to `running` violates that unique index. Reproduced against Postgres 16:
 *      `duplicate key value violates unique constraint "idx_erasure_jobs_active_owner"`.
 *
 * The apparent conflict — "mark `failed`" vs "throw so SQS retries" — dissolves once *recording* an
 * error and *ending* a job are treated as the separate things they are. The row stays `running` because
 * that is the truth: the message is still queued for redelivery, so the erasure IS still in flight.
 * `attempts` + `last_error` carry the diagnosis, SQS and its DLQ carry the retry, and the sweeper
 * carries the recovery. Deciding to GIVE UP is a different decision, owned by whatever drains the DLQ
 * (T136b) — not by one failed attempt. A `running` job is also why a concurrent re-POST correctly gets
 * `202` with this same job id rather than a second one: the request has not failed, it is still running.
 *
 * @param db - The recipe database handle.
 * @param jobId - The claimed job's id.
 * @param error - The thrown value; non-`Error` throws are stringified rather than dropped.
 * @sideEffect Updates `account_erasure_jobs.last_error`.
 */
export const recordErasureJobError = async (
    db: NodePgDatabase<Record<string, never>>,
    jobId: string,
    error: unknown,
): Promise<void> => {
    await db.execute(sql`
        UPDATE account_erasure_jobs
        SET last_error = ${lastErrorText(error)}, updated_at = now()
        WHERE id = ${jobId}
    `);
};

/**
 * A failed statement's error without its params. Drizzle's message lists them, and erasure's writes bind the media
 * keys, which must reach neither `last_error` nor a log. The statement text and the SQLSTATE stay.
 *
 * @param error - The thrown value.
 * @returns The same value, unless it is Drizzle's query error. Pure.
 */
const withoutStatementParams = (error: unknown): unknown => {
    if (!(error instanceof DrizzleQueryError)) {
        return error;
    }

    const cause: unknown = error.cause;
    const code = typeof cause === 'object' && cause !== null && 'code' in cause ? cause.code : undefined;

    return new Error(`Failed query (SQLSTATE ${typeof code === 'string' ? code : 'unknown'}): ${error.query}`);
};

/**
 * The text persisted to a job's `last_error` — the thrown message, stringified when a non-`Error` was thrown, capped
 * at {@link MAX_LAST_ERROR_LENGTH}. One definition for both job tables, so the two annotations cannot drift.
 *
 * @param error - The thrown value.
 * @returns The bounded annotation. Pure.
 */
const lastErrorText = (error: unknown): string =>
    (error instanceof Error ? error.message : String(error)).slice(0, MAX_LAST_ERROR_LENGTH);

/**
 * The claimed `test_reset_jobs` row a reset invocation is accountable for, and the attempt its claim counted. A `type`
 * for Drizzle's `execute<T>`.
 *
 * `attempts` is the claim's identity: only a claim increments it, so a completion or a release guarded on it touches
 * the row only while THIS invocation still holds it.
 */
export type TestResetJobClaim = {
    readonly id: string;
    readonly attempts: number;
};

/**
 * Claim the principal's QUEUED reset job, marking it `running` and counting the attempt (ADR-0040).
 *
 * The counterpart of {@link claimErasureJob}, resolved by `user_id` for the same reason:
 * `idx_test_reset_jobs_active_user` makes "the active reset job for this user" unique, so the message needs no job
 * id and cannot name a job that is no longer the active one.
 *
 * ⛔ **`queued` ONLY — the second place this path departs from erasure (LOW-5).** An erasure claim also takes a
 * `running` job, because re-running its idempotent statements over data that is gone for good is harmless. A reset's
 * principal is live again the moment its reset completes, so two deliveries purging at once is not harmless: the
 * later purge's READ COMMITTED statements and its owner-prefix sweep reach writes a test run made after the first
 * purge completed. `running` therefore means "an invocation owns this job", and a second delivery claims nothing. A
 * failed invocation hands its own claim back ({@link recordTestResetJobError}); a DEAD one (a Lambda timeout, which
 * records nothing) is handed back by the erasure sweeper once the row is idle past its staleness window — longer
 * than the worker's timeout — at the cost of recovery waiting for that window instead of the next SQS redelivery.
 *
 * @param db - The recipe database handle.
 * @param ownerId - The test principal being reset.
 * @returns The claim, or `undefined` when the principal has no queued reset (none at all, one already running, or one
 *   finished).
 * @sideEffect Updates `test_reset_jobs`.
 */
export const claimTestResetJob = async (
    db: NodePgDatabase<Record<string, never>>,
    ownerId: string,
): Promise<TestResetJobClaim | undefined> => {
    const result = await db.execute<TestResetJobClaim>(sql`
        UPDATE test_reset_jobs
        SET status = 'running', attempts = attempts + 1, updated_at = now()
        WHERE user_id = ${ownerId} AND status = 'queued'
        RETURNING id, attempts
    `);

    return result.rows[0];
};

/**
 * Does THIS database hold any `test_reset_jobs` row for the principal, in any status? The reset path's half of the
 * interlock {@link erasureJobExistsForOwner} documents: it tells a finished reset's duplicate delivery (a row exists)
 * from a misrouted message (no row at all).
 *
 * @param db - The recipe database handle.
 * @param ownerId - The principal the message names.
 * @returns True when a row exists.
 * @sideEffect Reads `test_reset_jobs`.
 */
export const testResetJobExistsForUser = async (
    db: NodePgDatabase<Record<string, never>>,
    ownerId: string,
): Promise<boolean> => {
    const result = await db.execute(sql`SELECT 1 FROM test_reset_jobs WHERE user_id = ${ownerId} LIMIT 1`);

    return result.rows.length > 0;
};

/**
 * Is the principal in THIS database's test-principal registry (`test_principals`, ADR-0040)?
 *
 * ⛔ The worker's own re-check of the registry. The route admitted the reset only because the signed `testPrincipal`
 * claim AND this row agreed; the worker cannot see the claim, but it can refuse to purge a user the registry does not
 * name. That turns "a producer bug enqueued a reset for a real user" from total data loss into a refused, surfaced
 * delivery. It is NOT an independent witness against a mis-marked Clerk user — the row is written from that same
 * claim (ADR-0040 §4).
 *
 * @param db - The recipe database handle.
 * @param ownerId - The principal the message names.
 * @returns True when a registry row exists.
 * @sideEffect Reads `test_principals`.
 */
export const isRegisteredTestPrincipal = async (
    db: NodePgDatabase<Record<string, never>>,
    ownerId: string,
): Promise<boolean> => {
    const result = await db.execute(sql`SELECT 1 FROM test_principals WHERE user_id = ${ownerId} LIMIT 1`);

    return result.rows.length > 0;
};

/**
 * Mark a claimed reset job `completed`, clearing a stale `last_error` — {@link markErasureJobCompleted}'s counterpart,
 * guarded on the claim.
 *
 * ⛔ `status = 'running' AND attempts = claim.attempts`, so a completion can only close the claim it holds. The row
 * can have moved on only one way: the sweeper judged this invocation dead, handed the job back to `queued`, and a newer
 * delivery claimed it. That delivery owns the job and will complete it, so a `false` here is reported, not thrown —
 * throwing would redeliver a message whose work is already owned.
 *
 * @param db - The recipe database handle.
 * @param claim - The claim this invocation made.
 * @returns `true` when this claim completed the job; `false` when a newer claim owns it.
 * @sideEffect Updates `test_reset_jobs`.
 */
export const markTestResetJobCompleted = async (
    db: NodePgDatabase<Record<string, never>>,
    claim: TestResetJobClaim,
): Promise<boolean> => {
    const result = await db.execute<{ id: string }>(sql`
        UPDATE test_reset_jobs SET status = 'completed', last_error = NULL, updated_at = now()
        WHERE id = ${claim.id} AND status = 'running' AND attempts = ${claim.attempts}
        RETURNING id
    `);

    return result.rows.length > 0;
};

/**
 * Annotate a reset job with its latest attempt's failure and RELEASE the claim back to `queued` — never terminal.
 *
 * ⛔ Non-terminal for {@link recordErasureJobError}'s two reasons, not re-argued here: writing `failed` would drop the
 * job out of the set `erasureSweeper` re-drains, and it would free `idx_test_reset_jobs_active_user` so a fresh
 * request's row collides with this message's redelivery. The give-up decision stays the sweeper's.
 *
 * ⛔ And RELEASED, unlike erasure's annotation, because a delivery claims only `queued` ({@link claimTestResetJob}):
 * left `running`, every SQS redelivery of a failed purge would claim nothing, acknowledge itself as a duplicate, and
 * the DLQ would never fill. Releasing is safe because a failed purge re-run is idempotent and the recipe service's
 * 423 write lock holds the principal still while the job is active. Guarded on the claim, so a late failure never
 * releases a newer invocation's claim.
 *
 * @param db - The recipe database handle.
 * @param claim - The claim this invocation made.
 * @param error - The thrown value.
 * @sideEffect Updates `test_reset_jobs`.
 */
export const recordTestResetJobError = async (
    db: NodePgDatabase<Record<string, never>>,
    claim: TestResetJobClaim,
    error: unknown,
): Promise<void> => {
    await db.execute(sql`
        UPDATE test_reset_jobs SET status = 'queued', last_error = ${lastErrorText(error)}, updated_at = now()
        WHERE id = ${claim.id} AND status = 'running' AND attempts = ${claim.attempts}
    `);
};

/** The scoped erasure's DB effect: which recipe ids were removed (their objects still need sweeping). */
export interface EraseRecipeRowsResult {
    /**
     * The recipe ids removed by THIS transaction — the owner's removed set. Empty on a replay after the
     * rows were already deleted.
     */
    readonly removedRecipeIds: string[];
}

/** A database handle or an open transaction: what the row step needs. */
type RecipeWriter = Pick<NodePgDatabase, 'execute' | 'transaction'>;

/**
 * Write the cook's LAST choice of recipes to publish on the job that is running, and return it.
 *
 * The rule, for a job of either kind: take the choice of the newest job that the COOK asked for, whatever its status, also
 * when it is empty. Jobs of a service hold no choice and are passed over; a cook who never asked gets none. A choice is
 * carried out once: when another job made at or after that one has a saved list, its row step already published or deleted
 * every chosen recipe, and the choice counts as empty. It is found when the job RUNS, so the row says what was used.
 *
 * @param tx - The open row transaction, which already holds this job's lock.
 * @param ownerId - The owner being erased.
 * @param jobId - The running job.
 * @returns The choice.
 * @throws {ErasureJobNotActiveError} When the job row is not found. Never an empty choice then: it would delete the chosen recipes.
 * @sideEffect Updates `account_erasure_jobs.publish_recipe_ids`.
 */
const takeDonationChoice = async (tx: RecipeWriter, ownerId: string, jobId: string): Promise<string[]> => {
    const result = await tx.execute<{ publishRecipeIds: string[] }>(sql`
        UPDATE account_erasure_jobs AS job
        SET publish_recipe_ids = COALESCE((
                SELECT CASE WHEN EXISTS (
                    SELECT 1 FROM account_erasure_jobs AS used
                    WHERE used.owner_id = job.owner_id AND used.id <> job.id
                      AND used.removed_recipe_ids IS NOT NULL AND used.created_at >= asked.created_at
                ) THEN '[]'::jsonb ELSE asked.publish_recipe_ids END
                FROM account_erasure_jobs AS asked
                WHERE asked.owner_id = job.owner_id AND asked.trigger_source = 'user'
                ORDER BY asked.created_at DESC, asked.id DESC LIMIT 1), '[]'::jsonb),
            updated_at = now()
        WHERE job.id = ${jobId} AND job.owner_id = ${ownerId}
        RETURNING job.publish_recipe_ids AS "publishRecipeIds"
    `);
    const row = result.rows.at(0);

    if (row === undefined) {
        throw new ErasureJobNotActiveError(ownerId, 'rowStep');
    }

    return row.publishRecipeIds;
};

/**
 * The row step of one active job: {@link eraseRecipeRows} with the cook's last choice, in one transaction that holds the
 * job's row from before the first delete until the commit, so the sweeper cannot fail the job in between and the removed
 * ids always land on it.
 *
 * DESIGN PATTERN: Unit of Work. The lock order is always the handle, then the job; the job lock is a statement of its own,
 * so that a choice the cook saves while it waits is read by the statement after it.
 *
 * @param db - The recipe database handle.
 * @param ownerId - The owner being erased.
 * @param jobId - The claimed job.
 * @throws {ErasureJobNotActiveError} When the job is no longer active; nothing is deleted.
 * @sideEffect Deletes and updates rows.
 */
export const eraseRowsForJob = async (db: NodePgDatabase, ownerId: string, jobId: string): Promise<void> => {
    await db.transaction(async (tx) => {
        // The first lock of every row step, so two runs of one cook queue here.
        await tx.execute(sql`SELECT 1 FROM author_handles WHERE user_id = ${ownerId} FOR UPDATE`);
        const locked = await tx.execute(sql`
            SELECT id FROM account_erasure_jobs
            WHERE id = ${jobId} AND owner_id = ${ownerId} AND status IN ('queued', 'running')
            FOR UPDATE
        `);

        if (locked.rows.length === 0) {
            throw new ErasureJobNotActiveError(ownerId, 'rowStep');
        }

        await eraseRecipeRows(tx, ownerId, await takeDonationChoice(tx, ownerId, jobId));
    });
};

/**
 * Perform the SCOPED (CR-002 / U3a+b+c) database side of erasure, atomically: donate the elected recipes,
 * remove the owner's owner-only content + collections + cross-recipe ratings, and pseudonymize what is
 * KEPT. The ids it removes are added to the job rows, which is where the sweep reads them.
 *
 * The statements run in ONE transaction, in this order — the order is load-bearing:
 *
 *  0a. **The row lock and the name.** After the handle row (step 11), every recipe of the owner is locked in id order and
 *     every stored giver name on them is cleared. The acts of the giver's permission move to the erasure's token with the
 *     attestations of step 5a.
 *  1. **Donate-flip (U3b), FIRST.** Elected recipes are set BOTH `visibility='public'` AND
 *     `status='published'` — a visibility-only flip would leave a donated *draft* owner-only (still
 *     removed). Scoped `AND owner_id = ownerId`, so an election id the owner does not own is a harmless
 *     no-op, never a way to publish someone else's recipe. A recipe the owner deleted (`deleted_at` set) is never
 *     published. Running first means the removed set is computed after it.
 *  2. **The removed set** is `owner_id = ownerId AND NOT (visibility='public' AND status='published' AND deleted_at IS NULL AND NOT held from readers)`
 *     — removed = owner-only (private OR draft, both a security boundary; a public *draft* is still owner-only), or held
 *     from readers, or deleted by the cook.
 *  3. **The removed ids are added to the job row's list**, in THIS transaction, from the `RETURNING` of the delete in
 *     step 6. A run after a crash reads them back and finishes the sweep. They are added, never replaced, so a later run of
 *     the same job that deletes one more recipe keeps the earlier ids.
 *  4. **Ratings root (CR-001 / FR-013b), before the recipe delete.** The owner's ratings on OTHER users'
 *     (surviving) recipes: `DELETE FROM recipe_ratings WHERE user_id = ownerId`. `recipe_id` CASCADEs so
 *     ratings on the owner's OWN recipes go with those recipes, but their ratings on everyone else's would
 *     otherwise survive. This bulk delete fires the STATEMENT-LEVEL aggregate trigger ONCE, re-deriving
 *     every affected survivor's `average_rating`/`rating_count` — NEVER written by hand (trigger-only). The
 *     erased user's stars leave the public average: anonymized, not merely detached.
 *  5. **Scoped clone-detach, before the delete.** `recipes.cloned_from_id → recipes.id` is `NO ACTION`
 *     and not deferrable (live `pg_constraint`), so any SURVIVING recipe pointing at a removed recipe makes
 *     the delete throw `recipes_cloned_from_id_fkey`. So every survivor whose `cloned_from_id` is in the
 *     removed set is detached first: `cloned_from_id = ANY(removed) AND id <> ALL(removed)`. Scoped to the
 *     removed set (NOT owner-wide) so a surviving public recipe's clone pointer is NOT corrupted; and the
 *     survivor guard is `id NOT IN removed`, **not** `owner_id <> ownerId` — because the donate-flip and
 *     self-clone make the owner's OWN kept recipe able to point at their OWN removed recipe (donate a clone
 *     P of a private source Q → P kept, Q removed, P→Q dangles), which `owner_id <> ownerId` would miss and
 *     the delete would then FK-fail. Rows in the removed set are NOT detached: they are deleted by the same
 *     statement as their source, and the NO ACTION check at end-of-statement sees both already gone.
 *  5a. **Statement attestations (migrations 0088 and 0090)**, before the delete. EVERY row of the account is kept (an attestation
 *     is kept while its recipe is public plus 6 years), so `account_id` is replaced by ONE random `erased_` token for this
 *     erasure on all of them, a removed recipe's included. Step 6's foreign key then empties `recipe_id` and `recipe_ref` keeps
 *     the id. Only the account moves, which is the UPDATE the table's append-only trigger admits while this account's erasure
 *     job is queued or running.
 *  6. **Scoped recipe delete.** `DELETE FROM recipes WHERE id = ANY(removed)` — NOT `WHERE owner_id`, so
 *     truly-public + donated recipes survive. A deletion never keeps a recipe, private or public: a
 *     tombstoned one is erased too (retention is not reachability). Cascades to `recipe_steps`, `ingredients` (the LINES),
 *     `recipe_photos`, `recipe_versions`, `recipe_collections`, `recipe_version_pending_archives`, and the
 *     ratings on the removed recipes — the schema owns that graph; re-deleting by hand would be dead SQL
 *     that rots when a cascade changes. The shared, owner-less table is `food_lookups`, which the cascade
 *     does NOT reach and step 13 handles on its own terms.
 *  7. **Clone-provenance handle (owner ruling 2026-08-25), BEFORE the collection delete.** See the
 *     "ONE RULE FOR HANDLES" note below — this is the one statement in the transaction that de-identifies a
 *     row belonging to SOMEBODY ELSE, and its ordering is load-bearing.
 *  8. **Collections (U3c).** `DELETE FROM collections WHERE owner_id = ownerId` — ALL of them, public and
 *     private, cascading to their memberships. Other users' cloned collections have `source_collection_id`
 *     SET NULL by the FK (clones survive; the "pull from source" path degrades to `COLLECTION_NOT_CLONED`).
 *  9. **Author-handle residue (U3b), AFTER the delete.** By now only KEPT rows remain for the owner, and
 *     each still carries a denormalized cleartext `recipes.author_handle`. Scrub every non-null one to the
 *     ULID-derived {@link pseudonymizedAuthorHandle}, so a kept recipe renders a consistent PSEUDONYMOUS
 *     author and no cleartext handle survives. (A row that had no handle keeps none — we do not fabricate
 *     authorship.)
 * 10. **Editor-handle residue (owner ruling 2026-08-25).** `recipe_versions.editor_handle` is the same
 *     denormalized display name one table over. A KEPT recipe's version rows are NOT reached by the cascade
 *     in step 6, so they survived carrying the cleartext. Scrubbed to the same pseudonym, keyed on
 *     `created_by` — the predicate `handleSyncWorker` itself uses to write this column.
 *     Steps 9 and 10 also CLEAR the username copies (`author_username`, `editor_username`, migration 0055) to
 *     NULL — never the pseudonym, which is a legal Clerk username (plan 2026-10-15-010 D10).
 * 11. **`author_handles` read-model root — now step 0, a TOMBSTONE rather than a delete (migration 0056).**
 *     The row used to be deleted here. But `handleSyncWorker`'s stale-snapshot guard is a comparison against that
 *     row, and a guard cannot refuse against a row that is gone: a late, redelivered or DLQ'd snapshot took the
 *     INSERT branch and wrote the real name back over the pseudonym steps 9-10 had put on the kept recipes. So the
 *     first statement of the transaction is an unconditional upsert that leaves `erased_at` set, `display_name` =
 *     the same pseudonym, `username` NULL; the handle-sync upsert refuses any row with `erased_at` set.
 *     ⛔ FIRST on purpose: handle-sync locks `author_handles` then `recipes`, so erasure takes them in the same
 *     order and the two transactions cannot deadlock. `COALESCE` keeps the first `erased_at` on a replay.
 * 12. **The daily import allowance ledger (004 FR-022, migration 0058)** — DELETED by `user_id`.
 *     It holds an opaque id, a channel and a unit count, and records when a person last pasted; nothing needs it once
 *     they are gone. Events also expire on their own after 24 h.
 * 18. **Public-version writing jobs (migration 0111)**: DELETED by `user_id`, after the recipes and the imports, in the
 *     lock order of a job's writers (its holder, then the job). The source records hold no cook's id and stay.
 *
 * ## ONE RULE FOR HANDLES — steps 7 and 10, and what step 7 deliberately costs
 *
 * A user's DISPLAY HANDLE is denormalized into three columns, and until this ruling only one of them was
 * pseudonymized. `collections.source_owner_handle` (migration 0016) is the clone-provenance freeze, and it is
 * the awkward one: **it lives on somebody else's row.** When B clones A's collection, B's row records A's
 * handle, so step 8's owner-keyed `DELETE` could never reach it — the same datum was destroyed in `recipes`
 * and left standing in `collections`, behind a green suite. Step 7 closes that, and step 10 closes the same
 * hole in `recipe_versions`. All three write the SAME {@link pseudonymizedAuthorHandle}, so a kept recipe and
 * a clone of that person's collection name the same stranger rather than two.
 *
 * ⚠️ **Accepted cost (owner, 2026-08-25): clone provenance degrades to "cloned from a deleted account".** B's
 * clone keeps its `source_collection_name` and renders a pseudonymous source owner. That is exactly what
 * `recipes.author_handle` already accepted for a kept public recipe, and it is the correct trade: the WHO is
 * identity and goes, the WHAT is authored content and stays.
 *
 * ⛔ **`source_collection_name` is NOT swept, deliberately.** A collection name is authored CONTENT, of the
 * same kind as the title of a truly-public recipe this erasure keeps by design — sweeping it would destroy
 * the clone's record of what it was cloned from while erasing nothing that identifies a person. The counter-
 * argument is real and stated rather than hidden: a name can embed a person ("Alice's Favourites"), exactly
 * as a recipe title can, and the system already accepts that for every kept public recipe. Consistency with
 * that standing decision wins; revisiting it is a ruling about recipe titles too, not about this column.
 *
 * ⛔ **Keyed on `source_collection_id`, NEVER on the handle STRING.** `author_handles.display_name` is
 * identity's `profiles.displayName` — no uniqueness constraint anywhere — so `WHERE source_owner_handle =
 * <the erased user's name>` would rewrite a bystander's provenance for an unrelated owner who happens to
 * share a display name, asserting a clone came from someone it did not. A repair that manufactures a false
 * record is worse than the residue it removes.
 *
 * ⚠️ **Stated residual: an ALREADY-ORPHANED clone is unreachable.** `source_collection_id` is `ON DELETE SET
 * NULL`, so a clone whose source collection was deleted through the ORDINARY delete path — before its owner
 * ever requested erasure — carries the frozen handle with no pointer left to key on, and nothing here can
 * find it without falling back to the unsound value match above. Closing it structurally means denormalizing
 * the source owner's ULID beside the handle (a `collections.source_owner_id`, mirroring how `recipes` carries
 * `owner_id` beside `author_handle`), which is a persisted-schema decision for the owner to take, not one to
 * take silently inside a sweep.
 * ⛔ **THREE STEPS STOOD HERE AND WERE REMOVED — owner ruling 2026-08-25, ADR-0027. Do not restore them.**
 *
 * They de-identified `ingredient_resolution_mappings` (step 10, plan U10 → U14), `ingredient_resolution_memos`
 * (step 11, migration 0026) and `ingredient_parse_corrections` (step 12, plan U21), each nulling a person
 * column and the ingredient phrase beside it. The owner ruled that **an ingredient phrase — the original a
 * cook typed, or a corrected one — is NOT private data**: it does not need to be erasable, and no sweep here
 * targets it.
 *
 * ⚠️ The person column SURVIVES on the two correction tiers, spelled `user_id` since migration 0033, and it
 * is deliberately NOT swept. It is there to count how many DISTINCT people made the same correction — the
 * corroboration signal that promotes a correction from personal to global — and it is also two of the three
 * `WHERE` clauses that ARE the authorization on those tables. Sweeping it would silently un-authorize a cook
 * from their own corrections and dissolve the count. The memo tier lost its column outright, because a memo
 * is the MODEL's conclusion and there is no correction there to count.
 *
 * ⛔ The retention posture and its residual risk are argued in ADR-0027, not here. Do not re-add a sweep for
 * these three tables on the strength of `erasureSweepCoverage.test.ts` going red — that gate now records them
 * in `RETAINED_BY_RULING`, and an entry there is the decision, not an oversight.
 *
 * `recipe_versions.created_by` is not swept independently — only the `editor_handle` beside it is (step 10).
 * The id is the pseudonymous ULID that `recipes.owner_id` legitimately survives as, and it is what step 10
 * KEYS ON; clearing it would leave the handle unreachable on the next run. For a REMOVED recipe the cascade
 * takes the whole row anyway: mutations are owner-only and `created_by` cannot diverge from its recipe's
 * `owner_id`. A "defensive" delete on top of that would destroy the version history of a user who never
 * asked to be erased, if that invariant ever broke.
 *
 * @param db - The recipe database handle.
 * @param ownerId - The owner being erased.
 * @param publishRecipeIds - The recipe ids the owner elected to publish (donate); empty ⇒ donate nothing.
 * @returns The ids removed by this transaction.
 * @sideEffect Deletes/updates rows in RDS (cascading), and captures the removed set on the job row.
 */
export const eraseRecipeRows = async (
    db: RecipeWriter,
    ownerId: string,
    publishRecipeIds: readonly string[],
): Promise<EraseRecipeRowsResult> => {
    const pseudonym = pseudonymizedAuthorHandle(ownerId);
    // ONE random token for this erasure (migration 0088): every attestation row of the account gets the same one (all are kept), it is
    // derived from nothing, and it is stored nowhere else, so it links the rows to each other and to no one.
    const attestationAccountToken = erasedAccountToken();
    // The election is bound as a single jsonb parameter (NOT `= ANY($1::uuid[])` over a JS array, which
    // drizzle list-EXPANDS into `ANY($1, $2, …)` — invalid for ANY). `jsonb_array_elements_text` turns the
    // one bound json string back into a set of ids the flip matches with `id IN (…)`; an empty election
    // yields no rows, so the flip safely matches nothing. Parameterized throughout — no SQL built from the
    // (client-originated) ids.
    const publishElectionJson = JSON.stringify([...publishRecipeIds]);

    // The removed set's predicate — the exact negation of "truly public". Named once so
    // the clone-detach subqueries and the DELETE key on the IDENTICAL rule; a drift
    // between any two of them would sweep a different set than it deleted.
    //    "Truly public" excludes a recipe the cook deleted (`deleted_at`): nobody can open it, so a deletion never keeps a row.
    //    It also excludes a recipe the read rule hides from readers (`recipe_held_from_readers`, ADR-0105): a held recipe is
    //    readable by nobody but its owner, so it is removed with the owner, never kept and never donated. The function takes the
    //    `recipes` row of its own FROM and the bound private-only keys, so no rule text or key list is copied here. The call shape
    //    mirrors `heldFromReadersSql` in recipe-service (no SQL text crosses a package boundary); each side's exact-SQL unit test pins its call.
    const heldFromReaders = sql`recipe_held_from_readers(recipes, ${PRIVATE_ONLY_SOURCE_KEYS_JSON}::jsonb)`;
    const ownerOnly = sql`owner_id = ${ownerId} AND NOT (visibility = 'public' AND status = 'published' AND deleted_at IS NULL AND NOT ${heldFromReaders})`;

    return db.transaction(async (tx) => {
        // 0. author_handles TOMBSTONE (migration 0056) — FIRST, so this transaction takes the `author_handles` lock
        //    before any `recipes` lock, the order `handleSyncWorker` already uses. An UNCONDITIONAL upsert: a user
        //    who never synced has no row to update and still needs the fence a late snapshot will meet. Steps 9-10
        //    write the same pseudonym onto the kept recipes and versions; `username` is NULL (a CHECK demands it).
        await tx.execute(sql`
            INSERT INTO author_handles (user_id, display_name, username, source_timestamp, erased_at)
            VALUES (${ownerId}, ${pseudonym}, NULL, now(), now())
            ON CONFLICT (user_id) DO UPDATE
                SET display_name = EXCLUDED.display_name,
                    username = NULL,
                    source_timestamp = EXCLUDED.source_timestamp,
                    erased_at = COALESCE(author_handles.erased_at, EXCLUDED.erased_at)
        `);

        // 0a. Every recipe of the cook is locked, in id order, before a row of theirs is read or changed (migration 0122): a
        //     grant of the giver's permission that is in flight is waited for and then cleaned, and a later one waits and is
        //     then refused, because the job is running. No private-slot lock here: this transaction holds the handle row, and a
        //     create or an edit takes the two in opposite orders.
        await tx.execute(sql`SELECT 1 FROM recipes WHERE owner_id = ${ownerId} ORDER BY id FOR UPDATE`);
        // 0b. A person's name goes with the cook who typed it, on every recipe that stays. A withdrawn-name act is not
        //     written: the cook is gone and no new grant can follow.
        await tx.execute(sql`
            UPDATE recipes
            SET giver_name = NULL, updated_at = now()
            WHERE owner_id = ${ownerId} AND giver_name IS NOT NULL
        `);

        // 1. Donate-flip (U3b): elected recipes → community-visible. BOTH columns; scoped to the owner.
        //    ⛔ NEVER a recipe the cook deleted (`deleted_at`): the choice can be older than the deletion, so it stays
        //    owner-only and is removed with its files below.
        //    ⛔ AND ONLY a recipe that `recipe_not_keepable_reason` (migration 0114) says nothing about, the one rule the
        //    owner's list also reads, so what the cook is offered is what is donated. It refuses a recipe the cook said is
        //    another person's (ADR-0095), one the read rule holds from readers (ADR-0105: a donation would publish it as the
        //    cook's own), one that holds a private food (ADR-0029 section 6: migration 0064 would roll this whole transaction
        //    back, and a dead author's private foods must stay unreferenced so they are deleted) and one whose cook owes a
        //    statement. A refused recipe is removed with the owner-only set below. The private-only labels are bound as ONE
        //    jsonb parameter from recipe-core.
        //    It refuses a recipe with a source record too (003B-FR-062a): only a published, readable public version stays.
        await tx.execute(sql`
            UPDATE recipes
            SET visibility = 'public', status = 'published', updated_at = now()
            WHERE id IN (SELECT jsonb_array_elements_text(${publishElectionJson}::jsonb)::uuid)
              AND owner_id = ${ownerId}
              AND deleted_at IS NULL
              AND recipe_not_keepable_reason(recipes, ${PRIVATE_ONLY_SOURCE_KEYS_JSON}::jsonb) IS NULL
        `);

        // 4. Ratings root (CR-001) — before the recipe delete; the statement trigger re-derives survivors.
        await tx.execute(sql`DELETE FROM recipe_ratings WHERE user_id = ${ownerId}`);

        // 5. Scoped clone-detach — every SURVIVOR (`id NOT IN removed`) pointing at a removed recipe
        //    (`cloned_from_id IN removed`). NOT `owner_id <> ownerId` (which would miss a donated/self-clone
        //    the owner KEEPS that points at their own removed recipe, then FK-fail the delete), and NOT
        //    owner-wide (which would null a pointer to a SURVIVING public recipe — provenance corruption).
        await tx.execute(sql`
            UPDATE recipes
            SET cloned_from_id = NULL, updated_at = now()
            WHERE cloned_from_id IN (SELECT id FROM recipes WHERE ${ownerOnly})
              AND id NOT IN (SELECT id FROM recipes WHERE ${ownerOnly})
        `);

        // 5a. Statement attestations (migrations 0088 and 0090) — BEFORE the recipe delete, and for EVERY row of the account. An
        //     attestation is kept while its recipe is public plus 6 years (ADR-0095 section 6), so the rows of a recipe step 6
        //     removes stay too: its foreign key empties `recipe_id` (`ON DELETE SET NULL`) and `recipe_ref` keeps the id. Only the
        //     account moves, to this erasure's one token (the append-only trigger admits exactly that UPDATE, and only while this
        //     account's erasure job is queued or running, which is the job the claim above holds), so what was chosen, in which
        //     wording and locale, and when, is kept and by whom is not. `account_id = ownerId` makes a replay a no-op: swapped
        //     rows no longer match.
        await tx.execute(sql`
            UPDATE recipe_statement_attestations
            SET account_id = ${attestationAccountToken}
            WHERE account_id = ${ownerId}
        `);
        // The staff account's source corrections are relabelled the same way (migration 0092): the record of what was
        // corrected stays, who corrected it does not.
        await tx.execute(sql`
            UPDATE recipe_source_corrections
            SET actor_account_id = ${attestationAccountToken}
            WHERE actor_account_id = ${ownerId}
        `);
        // A staff hold clear names its actor the same way (migration 0100); an earned clear has no actor and is untouched.
        await tx.execute(sql`
            UPDATE recipe_source_hold_clears
            SET actor_account_id = ${attestationAccountToken}
            WHERE actor_account_id = ${ownerId}
        `);
        // The acts of the giver's permission (migration 0122): the cook's own grants, and a staff account's withdrawals.
        await tx.execute(sql`
            UPDATE recipe_giver_permissions
            SET actor_account_id = ${attestationAccountToken}
            WHERE actor_account_id = ${ownerId}
        `);

        // 6. Scoped recipe delete — the removed set (post-flip), NOT owner-wide, so truly-public +
        //    donated survive.
        //    The ids come from the delete itself. A SELECT of their own could see other rows than the delete does at READ
        //    COMMITTED, and then a recipe is deleted with no saved id, or kept while its files go.
        const removed = await tx.execute<{ id: string; media_key: string }>(
            sql`DELETE FROM recipes WHERE ${ownerOnly} RETURNING id, media_key`,
        );
        const removedRecipeIds = removed.rows.map((row) => row.id);
        const removedKeys = JSON.stringify(Object.fromEntries(removed.rows.map((row) => [row.id, row.media_key])));

        // 6a. The ids and media keys are ADDED to the job, in this transaction, so no row is deleted without them being
        //     saved. A job that already lists ids but holds no keys gets a null entry for each of those first, so
        //     every listed id has an entry. The expression reads the list as it was before this UPDATE.
        await tx.execute(sql`
            UPDATE account_erasure_jobs
            SET removed_recipe_ids = COALESCE(removed_recipe_ids, '[]'::jsonb) || ${JSON.stringify(removedRecipeIds)}::jsonb,
                removed_media_keys = COALESCE(
                    removed_media_keys,
                    (SELECT jsonb_object_agg(e.id, 'null'::jsonb) FROM jsonb_array_elements_text(removed_recipe_ids) AS e(id)),
                    '{}'::jsonb) || ${removedKeys}::jsonb,
                updated_at = now()
            WHERE owner_id = ${ownerId}
              AND status IN ('queued', 'running')
        `);

        // 7. Clone-provenance handle residue (owner ruling 2026-08-25) — BEFORE the collection delete, which
        //    is what nulls the pointer this keys on. Keyed on `source_collection_id`, NEVER on the handle
        //    STRING: a display name is not unique, so a value match would rewrite a bystander's provenance
        //    for an unrelated owner who happens to share one.
        await tx.execute(sql`
            UPDATE collections
            SET source_owner_handle = ${pseudonym}, updated_at = now()
            WHERE source_owner_handle IS NOT NULL
              AND source_collection_id IN (SELECT id FROM collections WHERE owner_id = ${ownerId})
        `);

        // 8. Collections (U3c) — all of the owner's, cascading to memberships. Clones survive (SET NULL FK).
        await tx.execute(sql`DELETE FROM collections WHERE owner_id = ${ownerId}`);

        // 9. Author-handle residue (U3b) — scrub the cleartext handle on KEPT rows to the pseudonym, and CLEAR
        //    the username beside it (plan 2026-10-15-010 D10). Only kept rows remain now, so this scopes by owner_id
        //    + either copy being present. A row with no display handle keeps none (CASE): authorship is never
        //    fabricated. ⛔ The username is NULLed, never pseudonymized — `user_<ULID>` is a legal Clerk username,
        //    so a pseudonym there could impersonate a real person.
        await tx.execute(sql`
            UPDATE recipes
            SET author_handle = CASE WHEN author_handle IS NULL THEN NULL ELSE ${pseudonym} END,
                author_username = NULL,
                updated_at = now()
            WHERE owner_id = ${ownerId} AND (author_handle IS NOT NULL OR author_username IS NOT NULL)
        `);

        // 10. Editor-handle residue (owner ruling 2026-08-25) — the SAME datum one table over, on the KEPT
        //     recipes' surviving version rows. Keyed on `created_by`, exactly as `handleSyncWorker` keys the
        //     rename fan-out that writes this column.
        await tx.execute(sql`
            UPDATE recipe_versions
            SET editor_handle = CASE WHEN editor_handle IS NULL THEN NULL ELSE ${pseudonym} END,
                editor_username = NULL
            WHERE created_by = ${ownerId} AND (editor_handle IS NOT NULL OR editor_username IS NOT NULL)
        `);

        // 11. (author_handles — moved to step 0 as a tombstone; see the docstring.)

        // 12. Parse jobs (plan U8/U9, 0039) — user-keyed rows carrying the cook's PASTED TEXT verbatim
        //     (`recipe_parse_job_lines.source_line` cascades from the job). Deleted outright: proposals
        //     bind nothing (R19), so nothing downstream references a job row and the whole record is the
        //     user's content. ⚠️ This is USER TEXT, not an ingredient phrase — ADR-0027's ruling above does
        //     not cover it, which is why this step exists while 10-12's old sweeps stay removed.
        await tx.execute(sql`DELETE FROM recipe_parse_jobs WHERE owner_id = ${ownerId}`);

        // 13. Private-food BINDINGS (plan U11/R20; the column moved from `ingredients` to `food_lookups`
        //     in migration 0051). A binding carries `food_owner_id` when the food it names is the dead
        //     author's PRIVATE authored one; it exists only so the author could reference that food.
        //     Unreferenced ones are DELETED (nothing needs it any more). A kept public recipe holds no
        //     private food (ADR-0029 section 4), so after the recipe deletes above every binding of the dead
        //     author's is unreferenced; the NOT EXISTS stays as the guard that a line is never orphaned, and
        //     a retained one is hidden from every living caller by the retrieval filter regardless.
        //
        //     ⚠️ `ingredients` is the RECIPE LINE since 0051, which is why the `NOT EXISTS` reads it: the
        //     subject of this DELETE is `food_lookups`, and the lines are what keep one alive.
        await tx.execute(sql`
            DELETE FROM food_lookups fl
             WHERE fl.food_owner_id = ${ownerId}
               AND NOT EXISTS (SELECT 1 FROM ingredients i WHERE i.food_lookup_id = fl.id)
        `);

        // ⛔ STEPS 10-12 (curated mappings, resolution memos, parse corrections) STOOD HERE AND WERE
        //    REMOVED — owner ruling 2026-08-25, ADR-0027. An ingredient phrase is not private data, so no
        //    statement here targets one, and the `user_id` those two correction tiers still carry is a
        //    DISTINCT-USER COUNTER and an authorization predicate rather than an erasure predicate. See the
        //    function docstring above before adding a fourth sweep to this transaction.

        // 14. Analytics events (analytics plan U2, migration 0043) — ANONYMIZED, never deleted (origin
        //     KD4/AE4). The rows and every folded lifetime count in `recipe_impact_signals` survive; the
        //     person is removed by nulling the actor id AND blanking the typed query text — deliberately
        //     STRICTER than ADR-0027's keep-the-phrase ruling, by decision: the search query is the
        //     user's own words, not a recipe's ingredient phrase. 0043's pair CHECK
        //     (`query_text IS NULL OR user_id IS NOT NULL`) makes that pairing structural, and 0043
        //     ships NO UPDATE trigger, so this statement provably moves no counts (KD6 — counts never
        //     decrement; the recipe-service integration suite is the tripwire). ⛔ Do NOT "fix" this
        //     into a DELETE: it would erase the history SC2 promises 015 and look correct in any test
        //     that only checks for a remaining user id.
        await tx.execute(sql`
            UPDATE analytics_events
            SET user_id = NULL, query_text = NULL
            WHERE user_id = ${ownerId}
        `);

        // 15. Test-principal bookkeeping (ADR-0040, migrations 0044/0045) — DELETED, every status. Both tables hold
        //     an opaque ULID and bookkeeping and nothing else, so there is nothing to keep and a row with a NULLed id
        //     would mean nothing. An erasure leaves no row naming the person, test principal or not. (Containment
        //     refuses a test principal's own erasure request at the route, so for a real user both deletes match
        //     nothing; a service-triggered erasure of a pool member still reaches them.)
        await tx.execute(sql`DELETE FROM test_principals WHERE user_id = ${ownerId}`);
        await tx.execute(sql`DELETE FROM test_reset_jobs WHERE user_id = ${ownerId}`);

        // 16. The daily import allowance ledger (004 FR-022, migration 0058) — DELETED. One opaque user id, a channel and a
        //     count: it records WHEN a person last pasted and nothing downstream needs it once they are gone, so there is
        //     nothing to keep and a NULLed id would mean nothing. Events also expire on their own after 24 h; this reaches
        //     the ones that have not yet.
        await tx.execute(sql`DELETE FROM import_allowance_events WHERE user_id = ${ownerId}`);

        // 17. Bulk recipe imports (ADR-0072, migration 0059) — DELETED. `recipe_imports.user_id` is the only user key of the
        //     three import tables: the header holds the cook's choices and wizard position, its items hold the recipes the
        //     cook sent and what they said about each (a citation is theirs), and its snapshot lines hold ids and the
        //     source's own words. ONE delete reaches all three by cascade, so items and lines are NOT hand-deleted here.
        //     The recipes an import saved are swept as recipes above (a public, published one is kept like any other);
        //     the database sets each kept ingredient's `import_line_id` to NULL, so the ingredient and its `bound_by`
        //     survive the import without pointing at a snapshot that no longer exists.
        await tx.execute(sql`DELETE FROM recipe_imports WHERE user_id = ${ownerId}`);

        // 18. Public-version writing jobs (0111). After the recipes and the imports: a job's writers lock its holder (one
        //     of those) before the job, and the other order can deadlock against them.
        await tx.execute(sql`DELETE FROM public_version_jobs WHERE user_id = ${ownerId}`);

        return { removedRecipeIds };
    });
};

/**
 * Purge EVERYTHING a registered test principal owns in the recipe database, atomically (ADR-0040). No public
 * carve-out, no donate election: a test-pool slot must start its next run from an empty world, so every user-keyed row
 * is DELETED, except the statement records (migration 0090) and the acts of the giver's permission (migration 0122), which
 * the database refuses to delete and which are relabelled to one `erased_` token instead. The caller has already claimed the `test_reset_jobs` row and re-checked the
 * `test_principals` registry; this function only removes rows.
 *
 * ⛔ Keep this a `const` bound to an arrow function. `testResetSweepCoverage.test.ts` reads the purge's statement set
 * from the template literals inside THIS `VariableDeclaration`, and a `function` declaration would hide every one.
 *
 * The statements run in ONE transaction, in this order — the order is load-bearing, and every step was checked
 * against the migrations that define the constraint it has to satisfy:
 *
 *  1. **Ratings on ANY recipe** — `DELETE FROM recipe_ratings WHERE user_id`. The ones on the principal's own recipes
 *     would cascade with them; the ones on other users' recipes would not. The STATEMENT-level aggregate trigger
 *     (0010) re-derives every affected survivor's `average_rating`/`rating_count`, so a test principal's stars leave
 *     a real recipe's public average. Never written by hand.
 *  2. **Detach OTHER owners' clones** — `recipes.cloned_from_id` is `NO ACTION` and not deferrable (0001), so another
 *     user's clone pointing at one of the principal's recipes makes step 3 throw. Every one of the principal's
 *     recipes is deleted, so the survivors are exactly `owner_id <> principal` — unlike erasure, which has to guard
 *     on the removed SET because it keeps some of the owner's own recipes.
 *  2b. **Statement records** — `UPDATE recipe_statement_attestations SET account_id` to one random `erased_` token. The
 *     append-only trigger refuses every DELETE and admits this swap for a registered test principal while its reset
 *     is running. The record stays, and who made it does not. Before step 3, while the rows still name their recipes.
 *     First the principal's recipes are locked in id order, so that a grant in flight is waited for. The acts of the
 *     giver's permission (`recipe_giver_permissions`) take the same token.
 *  3. **Every recipe** — `DELETE FROM recipes WHERE owner_id`: public and private, published and draft, tombstoned
 *     and live. Cascades (0001/0004/0010) to steps, ingredient lines, photos, versions (so `recipe_versions.created_by`
 *     goes with them — mutations are owner-only), collection memberships — including in OTHER users' collections —
 *     pending archives and the ratings on those recipes.
 *  4. **Collections** — all of them, cascading to memberships; other users' cloned collections have
 *     `source_collection_id` SET NULL by the FK (0003).
 *  5. **`author_handles`** — user-keyed, no FK.
 *  6. **Parse jobs** (0039) — cascading to their lines.
 *  7. **Private-food bindings** (`food_lookups`, since migration 0051) that no `ingredients` LINE still
 *     references. AFTER step 3, so the principal's own lines are gone and only OTHER users' references can keep a
 *     binding. A referenced one is RETAINED, `food_owner_id` intact: `ingredients.food_lookup_id` is `RESTRICT`, so
 *     deleting it would fail the transaction, and nulling another user's line is not even representable now that
 *     the column is NOT NULL — which would corrupt their recipe if it were.
 *  8. **Analytics events** — DELETED by `user_id` (erasure anonymizes; a purge keeps nothing). Safe for the folded
 *     counts: 0043 ships exactly ONE trigger, `AFTER INSERT`, so a DELETE cannot decrement `recipe_impact_signals`.
 *     ⚠️ Those counts are RECIPE-keyed and carry no user column, so they are outside this purge by key — events other
 *     users generated about the principal's recipes, and the counts they folded, stay. Keeping test traffic out of
 *     real counts is containment's job upstream (ADR-0040), not something a reset can undo after the fact.
 *  8b. **The daily import allowance ledger** (004 FR-022, 0058) — DELETED by `user_id`. It outlives a run by up to
 *     24 h, so without this a reset principal (the k6 pool, a deployed fixture user) is refused `429
 *     IMPORT_QUOTA_EXCEEDED` on a repeat run within the day.
 *  8d. **Public-version writing jobs** (0111): DELETED by `user_id`, after the recipes and the imports, in the lock
 *     order of a job's writers (its holder, then the job).
 *  9. **The two correction tiers** (0021 `ingredient_resolution_mappings`, 0029 `ingredient_parse_corrections`) —
 *     hard-deleted by `user_id` under the 2026-09-13 owner ruling amending ADR-0027 for a principal the claim AND the
 *     registry both name. (Erasure still does NOT sweep these tables.) Both carry three `NO ACTION` self-FKs, so the
 *     delete is two statements per table over one DOOMED set:
 *       - DOOMED = the principal's rows, closed transitively over `corroborated_a`/`corroborated_b`. A
 *         `corroboration` binding citing a doomed row must itself be doomed, never detached:
 *         `…_corroboration_cites_both` makes both citations non-NULL on a binding. Deleting that binding un-promotes a
 *         correction the OTHER cook half-earned; their own author row survives, and a second real corroborator can
 *         promote it again. That is the intended containment outcome — a promotion a test principal contributed to
 *         was never a real consensus.
 *       - First NULL `superseded_by` on every row pointing INTO the set. `…_supersession_coherent` allows
 *         `superseded_by NULL` with `superseded_at` set, so a real user's row a doomed row superseded stays RETIRED,
 *         with no successor — deliberately not revived, because reviving a global row can collide with
 *         `idx_*_live_global` and would re-assert a ruling someone chose to replace.
 *       - Then delete the set. Doomed rows pointing at each other go in one statement: `NO ACTION` is checked at the
 *         end of the statement, when both ends are gone — the same property step 2 relies on.
 *     The set is recomputed by the second statement rather than bound as an array; a concurrent transaction that
 *     cites a doomed row between the two makes the delete fail and the transaction roll back — a refused, retried
 *     reset, never a partial one.
 *
 * ⛔ DELIBERATELY UNTOUCHED — each with its reason in `testResetSweepCoverage.test.ts`'s `EXEMPT_FROM_TEST_RESET`:
 * `account_erasure_jobs` (the erasure legal record), `test_principals` (the registry must keep agreeing or the next
 * reset of the slot is refused), `test_reset_jobs` (the job this purge runs under), `recipe_versions.created_by`
 * (reached by step 3's cascade).
 *
 * ⚠️ Residual, stated rather than hidden: `collections.source_owner_handle` on ANOTHER user's clone of the principal's
 * collection keeps the principal's display handle — this function deletes and never pseudonymizes, and that row is
 * somebody else's. Containment is what keeps real users from cloning a test principal's content.
 *
 * @param db - The recipe database handle.
 * @param ownerId - The registered test principal being purged.
 * @sideEffect Deletes/updates rows in RDS (cascading).
 */
export const purgeTestPrincipalRows = async (
    db: NodePgDatabase<Record<string, never>>,
    ownerId: string,
): Promise<void> => {
    // Named once per tier so the pointer-nulling UPDATE and the DELETE close over the IDENTICAL set; the table name
    // stays a literal in each so `testResetSweepCoverage.test.ts` can read which tables the purge mutates.
    const doomedMappings = sql`
        WITH RECURSIVE doomed(id) AS (
            SELECT id FROM ingredient_resolution_mappings WHERE user_id = ${ownerId}
            UNION
            SELECT m.id FROM ingredient_resolution_mappings m, doomed
             WHERE m.corroborated_a = doomed.id OR m.corroborated_b = doomed.id
        )
    `;
    const doomedCorrections = sql`
        WITH RECURSIVE doomed(id) AS (
            SELECT id FROM ingredient_parse_corrections WHERE user_id = ${ownerId}
            UNION
            SELECT c.id FROM ingredient_parse_corrections c, doomed
             WHERE c.corroborated_a = doomed.id OR c.corroborated_b = doomed.id
        )
    `;

    // ONE random token for this reset: every statement record of the principal moves to it (step 2b).
    const resetAccountToken = erasedAccountToken();

    await db.transaction(async (tx) => {
        // 1. Ratings on anyone's recipes; the statement trigger re-derives every survivor's aggregate.
        await tx.execute(sql`DELETE FROM recipe_ratings WHERE user_id = ${ownerId}`);

        // 2. Detach other owners' clones of the principal's recipes (NO ACTION FK), before the delete.
        await tx.execute(sql`
            UPDATE recipes
            SET cloned_from_id = NULL, updated_at = now()
            WHERE cloned_from_id IN (SELECT id FROM recipes WHERE owner_id = ${ownerId})
              AND owner_id <> ${ownerId}
        `);

        // Its recipes are locked in id order first, as in the erasure (migration 0122): a grant in flight is waited for, so
        // its act is relabelled below.
        await tx.execute(sql`SELECT 1 FROM recipes WHERE owner_id = ${ownerId} ORDER BY id FOR UPDATE`);

        // 2b. The principal's statement records are relabelled, never deleted: the append-only trigger (0090) refuses every
        //     DELETE and admits this swap only while the principal's reset job is running, which the caller's claim guarantees.
        //     The account moves to ONE random token, so the record of what was chosen stays and who chose it does not. Before
        //     step 3, while the rows still name their recipes. `account_id = ownerId` makes a replay a no-op.
        await tx.execute(sql`
            UPDATE recipe_statement_attestations
            SET account_id = ${resetAccountToken}
            WHERE account_id = ${ownerId}
        `);
        // The staff account's source corrections are relabelled the same way (migration 0092): the record of what was
        // corrected stays, who corrected it does not.
        await tx.execute(sql`
            UPDATE recipe_source_corrections
            SET actor_account_id = ${resetAccountToken}
            WHERE actor_account_id = ${ownerId}
        `);
        // A staff hold clear names its actor the same way (migration 0100); an earned clear has no actor and is untouched.
        await tx.execute(sql`
            UPDATE recipe_source_hold_clears
            SET actor_account_id = ${resetAccountToken}
            WHERE actor_account_id = ${ownerId}
        `);
        // The acts of the giver's permission are relabelled, never deleted (migration 0122). Its recipes are deleted next,
        // so no name is left to clear.
        await tx.execute(sql`
            UPDATE recipe_giver_permissions
            SET actor_account_id = ${resetAccountToken}
            WHERE actor_account_id = ${ownerId}
        `);

        // 3. Every recipe — no visibility/status carve-out, no tombstone filter. Cascades the recipe graph.
        await tx.execute(sql`DELETE FROM recipes WHERE owner_id = ${ownerId}`);

        // 4-6. Collections (cascading memberships), the handle read-model row, parse jobs (cascading lines).
        await tx.execute(sql`DELETE FROM collections WHERE owner_id = ${ownerId}`);
        await tx.execute(sql`DELETE FROM author_handles WHERE user_id = ${ownerId}`);
        await tx.execute(sql`DELETE FROM recipe_parse_jobs WHERE owner_id = ${ownerId}`);

        // 7. Private-food bindings nothing still lines against — after step 3, so only OTHER users' lines count.
        await tx.execute(sql`
            DELETE FROM food_lookups fl
             WHERE fl.food_owner_id = ${ownerId}
               AND NOT EXISTS (SELECT 1 FROM ingredients i WHERE i.food_lookup_id = fl.id)
        `);

        // 8. Analytics events — DELETE is count-safe: 0043 has no DELETE trigger, so recipe_impact_signals never moves.
        await tx.execute(sql`DELETE FROM analytics_events WHERE user_id = ${ownerId}`);

        // 8b. The daily import allowance ledger (004 FR-022, 0058). Deleted, and it matters HERE for a second reason: the
        //     ledger outlives a run by up to 24 h, so a purge that left it would make a reset principal (the k6 pool, a
        //     deployed fixture user) hit `429 IMPORT_QUOTA_EXCEEDED` on a repeat run within the day.
        await tx.execute(sql`DELETE FROM import_allowance_events WHERE user_id = ${ownerId}`);

        // 8c. Bulk recipe imports (ADR-0072). The same ONE delete as the erasure sweep: items and snapshot lines go by
        //     cascade. A principal reset mid-import must not wake to a half-finished import it never started.
        await tx.execute(sql`DELETE FROM recipe_imports WHERE user_id = ${ownerId}`);

        // 8d. Public-version writing jobs, after their holders (the recipes and the imports), as in the erasure.
        await tx.execute(sql`DELETE FROM public_version_jobs WHERE user_id = ${ownerId}`);

        // 9. The correction tiers: null successor pointers into the doomed set, then delete the set.
        await tx.execute(sql`
            ${doomedMappings}
            UPDATE ingredient_resolution_mappings SET superseded_by = NULL
             WHERE superseded_by IN (SELECT id FROM doomed)
        `);
        await tx.execute(sql`
            ${doomedMappings}
            DELETE FROM ingredient_resolution_mappings WHERE id IN (SELECT id FROM doomed)
        `);
        await tx.execute(sql`
            ${doomedCorrections}
            UPDATE ingredient_parse_corrections SET superseded_by = NULL
             WHERE superseded_by IN (SELECT id FROM doomed)
        `);
        await tx.execute(sql`
            ${doomedCorrections}
            DELETE FROM ingredient_parse_corrections WHERE id IN (SELECT id FROM doomed)
        `);
    });
};

/** One form of one removed recipe in one bucket: how many objects went, or why none were counted. */
export interface RecipeSweepResult {
    readonly bucket: string;
    readonly deleted: number;
    readonly error?: Error;
}

/**
 * Delete every object of ONE removed recipe, in every key form and bucket at the same time (CR-002 / U3a). Idempotent:
 * an empty prefix yields nothing to delete. Each prefix is per RECIPE, never per owner, because erasure keeps the
 * owner's public recipes. It waits for all of them, so one failure never hides or stops the others; the caller decides
 * what a failure means.
 *
 * @param client - The S3 client.
 * @param buckets - The buckets to sweep.
 * @param prefixes - The recipe's prefixes, from `erasedObjectPrefixes`.
 * @returns One result per prefix and bucket.
 * @sideEffect Deletes objects from S3.
 */
export const sweepRecipeObjects = async (
    client: S3Client,
    buckets: readonly string[],
    prefixes: readonly RemovedPrefix[],
): Promise<readonly RecipeSweepResult[]> =>
    Promise.all(
        prefixes.flatMap(({ recipeId, form, prefix }) =>
            buckets.map(async (bucket): Promise<RecipeSweepResult> => {
                try {
                    const what = `recipe ${recipeId} (${form} form)`;

                    return { bucket, deleted: await deleteObjectsUnderPrefix(client, bucket, prefix, what) };
                } catch (thrown) {
                    return {
                        bucket,
                        deleted: 0,
                        error:
                            thrown instanceof Error
                                ? thrown
                                : new Error('a sweep threw a value that is no Error', { cause: thrown }),
                    };
                }
            }),
        ),
    );

/**
 * Sweep the removed recipes one after another, and count what went from each bucket. It stops at the first failed recipe
 * and throws that recipe's error, so the job stays open for a retry.
 *
 * Scoped, per removed recipe (U3a), never the owner prefix, so truly-public and donated media survive. The caller
 * resolves both buckets up-front, so a media sweep never runs without the archive bucket it must also sweep.
 *
 * @param client - The S3 client.
 * @param buckets - The media and version-archive buckets.
 * @param recipes - The removed recipes with their prefixes, from the erasure plan.
 * @returns The number of objects deleted from each bucket.
 * @sideEffect Deletes objects from S3.
 */
const sweepRemovedRecipes = async (
    client: S3Client,
    buckets: ErasureBuckets,
    recipes: ErasurePlan['recipes'],
): Promise<{ readonly deletedMedia: number; readonly deletedArchives: number }> => {
    let deletedMedia = 0;
    let deletedArchives = 0;

    for (const { prefixes } of recipes) {
        const results = await sweepRecipeObjects(client, [buckets.media, buckets.archive], prefixes);
        const sweepError = results.find((result) => result.error !== undefined)?.error;

        if (sweepError) {
            throw sweepError;
        }

        for (const result of results) {
            if (result.bucket === buckets.media) {
                deletedMedia += result.deleted;
            } else {
                deletedArchives += result.deleted;
            }
        }
    }

    return { deletedMedia, deletedArchives };
};

/**
 * Delete EVERY object under a test principal's whole owner prefix in one bucket (ADR-0040). Idempotent.
 *
 * **Owner-wide, deliberately — the opposite of {@link sweepRecipeObjects}' choice, for the opposite reason.** Erasure
 * keeps truly-public recipes, so it must not touch the owner prefix. A test-principal purge keeps NOTHING, and an
 * owner-prefix sweep also reaches what a per-recipe sweep cannot: an object orphaned under the owner by a late
 * write whose recipe row is already gone.
 *
 * ⛔ The owner must be a strict ULID, not merely non-blank. This is the widest prefix any worker deletes under, so
 * the guard is the one thing between a malformed id and `recipes/` or a sibling owner's subtree: `recipes` alone
 * would yield `recipes/recipes/`, and a partial id is a prefix of every owner that shares it — which a ULID's fixed
 * 26 characters make impossible.
 *
 * @param client - The S3 client.
 * @param bucket - The bucket to sweep.
 * @param ownerId - The test principal whose objects are purged.
 * @param ownerKey - The principal's media key, or null when they have none; its prefix is emptied too.
 * @returns The number of objects deleted.
 * @throws {InvalidErasureMessageError} When `ownerId` is not a valid ULID.
 * @throws When S3 reports a per-key delete failure.
 * @sideEffect Deletes objects from S3.
 */
export const eraseOwnerObjects = async (
    client: S3Client,
    bucket: string,
    ownerId: string,
    ownerKey: MediaKey | null,
): Promise<number> => {
    if (!isAppUserUlid(ownerId)) {
        throw new InvalidErasureMessageError(`ownerId must be a valid ULID to sweep the owner prefix in ${bucket}`);
    }

    let deleted = await deleteObjectsUnderPrefix(client, bucket, ownerIdPrefix(ownerId), 'the owner prefix (old form)');

    if (ownerKey !== null) {
        deleted += await deleteObjectsUnderPrefix(
            client,
            bucket,
            ownerMediaPrefix(ownerKey),
            'the owner prefix (new form)',
        );
    }

    return deleted;
};

/**
 * List and batch-delete every object under one prefix, page by page — the loop both sweeps share, so the "a 200 with
 * `Errors` is not success" rule lives once. Callers own the prefix's safety; this function trusts it.
 *
 * A page is always a safe batch: `ListObjectsV2` returns at most 1000 keys and `DeleteObjects` accepts at most 1000.
 *
 * ⛔ A failure's text goes to the logs and to `last_error`, so it holds `what`, the bucket and S3's error code, never
 * the prefix, a key or S3's own message (which can name the object), and it carries no `cause` for a logger to follow.
 * A refused call's error keeps the code as its `name`, so a caller can still tell one refusal from another.
 *
 * @param client - The S3 client.
 * @param bucket - The bucket to sweep.
 * @param prefix - The already-validated key prefix.
 * @param what - What is being swept, with no key in it.
 * @returns The number of objects deleted.
 * @throws When S3 refuses a call or reports a per-key delete failure.
 * @sideEffect Deletes objects from S3.
 */
const deleteObjectsUnderPrefix = async (
    client: S3Client,
    bucket: string,
    prefix: string,
    what: string,
): Promise<number> => {
    const failure = (detail: string): Error =>
        new Error(`account-erasure-worker: S3 failed to delete ${what} from ${bucket}: ${detail}`);
    let deleted = 0;
    let continuationToken: string | undefined;

    do {
        const listed = await withoutS3Text(
            client.send(
                new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: continuationToken }),
            ),
            failure,
        );
        const objects = (listed.Contents ?? []).flatMap((entry) => (entry.Key ? [{ Key: entry.Key }] : []));

        if (objects.length > 0) {
            const result = await withoutS3Text(
                client.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: objects } })),
                failure,
            );

            // `DeleteObjects` is a BATCH api: S3 answers 200 and reports per-key failures in `Errors`
            // rather than raising, so the SDK does not throw. Taking "no exception" for "deleted" would
            // count an object still sitting in the bucket as erased and let the job be marked
            // `completed` — a false erasure with no signal anywhere. The throw sends the record back to
            // SQS, where a transient failure retries and a persistent one (e.g. an object-lock or a
            // policy denial) surfaces in the DLQ instead of being papered over.
            if (result.Errors && result.Errors.length > 0) {
                throw failure(
                    `${String(result.Errors.length)} of ${String(objects.length)} object(s), first ${result.Errors[0]?.Code ?? 'no code'}`,
                );
            }

            deleted += objects.length;
        }

        continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
    } while (continuationToken);

    return deleted;
};

/**
 * The cook's stored media key, or null for a cook who never had a recipe.
 *
 * @sideEffect Reads `owner_media_keys`.
 */
const readOwnerMediaKey = async (db: NodePgDatabase, ownerId: string): Promise<string | null> => {
    const result = await db.execute<{ media_key: string }>(
        sql`SELECT media_key FROM owner_media_keys WHERE owner_id = ${ownerId}`,
    );

    return result.rows[0]?.media_key ?? null;
};

/** The two buckets an owner's objects live in — both keyed under the same owner prefix (ARCH-BE-3). */
interface ErasureBuckets {
    readonly media: string;
    readonly archive: string;
}

/**
 * Dispatch one record on the kind of work it asks for (ADR-0040). The body is parsed ONCE.
 *
 * DESIGN PATTERN: Visitor — an exhaustive `switch` over the `ErasureQueueMessageKind` union, with `never` in the
 * default so a kind added to `@kitchensink/recipe-core` without a branch here is a compile error.
 *
 * @param record - The raw SQS record.
 * @param buckets - Both object buckets.
 * @param cdn - The CDN invalidation port.
 * @throws {SyntaxError} When the body is not JSON.
 * @throws {InvalidErasureMessageError} When the kind is unrecognised or the owner is malformed — never acked.
 * @sideEffect Whatever the dispatched path does.
 */
const processRecord = async (record: SQSRecord, buckets: ErasureBuckets, cdn: CdnInvalidationPort): Promise<void> => {
    const body: unknown = JSON.parse(record.body);
    const kind = erasureQueueMessageKind(body);

    switch (kind) {
        case undefined: {
            // ⛔ FAIL, never ack and never default: a kind this consumer does not understand must not run the most
            // destructive work in the system under a name it was never given, and must not vanish either.
            const stated = typeof body === 'object' && body !== null && 'kind' in body ? body.kind : body;

            throw new InvalidErasureMessageError(`unrecognised message kind ${JSON.stringify(stated)}`);
        }

        case 'accountErasure':
            await eraseAccount(readAccountErasureMessage(body), buckets, cdn);

            return;
        case 'testPrincipalReset':
            await resetTestPrincipal(readTestPrincipalResetMessage(body), buckets, cdn);

            return;

        default: {
            const unhandled: never = kind;

            throw new InvalidErasureMessageError(`unhandled message kind ${String(unhandled)}`);
        }
    }
};

/**
 * The GDPR erasure path — unchanged by ADR-0040 apart from receiving its message from the dispatcher.
 *
 * @param message - The validated erasure message.
 * @param buckets - Both object buckets.
 * @param cdn - The CDN invalidation port.
 * @sideEffect Deletes/updates RDS rows and S3 objects, invalidates the CDN, updates `account_erasure_jobs`.
 */
const eraseAccount = async (
    { ownerId }: AccountErasureMessage,
    buckets: ErasureBuckets,
    cdn: CdnInvalidationPort,
): Promise<void> => {
    const db = getRecipeDb();

    const job = await claimErasureJob(db, ownerId);

    // A run that claimed no job deletes and changes nothing: only an active job authorizes destructive work. What the
    // delivery counts as depends on what this database holds for the owner.
    if (!job) {
        if (await hasCompletedErasureJob(db, ownerId)) {
            return;
        }

        // Only `failed` jobs: nobody has erased this cook, so the delivery fails and reaches the dead-letter queue. A
        // newer request meanwhile gives a retry its job.
        if (await erasureJobExistsForOwner(db, ownerId)) {
            throw new ErasureJobNotActiveError(ownerId, 'claim');
        }

        // ⛔ REFUSE AND FAIL, never refuse and acknowledge: no row at all means the message was MISROUTED to the wrong
        // database. See `MisroutedErasureMessageError` for why the throw is the whole point.
        logger.warn('account-erasure-worker: no erasure job for owner in this database — refusing to erase', {
            ownerId,
        });

        throw new MisroutedErasureMessageError(ownerId, 'account_erasure_jobs');
    }

    try {
        // The rows, with the cook's last choice from the job rows, never from the SQS message: a stale, forged or empty
        // message can neither delete a donated recipe nor donate one that the cook did not choose.
        await eraseRowsForJob(db, ownerId, job.id);

        // Read after the commit: every recipe that any erasure of this cook deleted, never the owner-wide prefix, which
        // would delete kept media. The whole plan is made before the first storage call, so a refusal deletes nothing.
        const { removed, recipes, cdnPaths } = await readErasurePlan(db, ownerId);

        const { deletedMedia, deletedArchives } = await sweepRemovedRecipes(s3, buckets, recipes);

        // HAZ-051/067/039: purge the CloudFront edge cache for the owner's media prefix so a stale edge
        // object cannot keep serving a REMOVED recipe's photos after the S3 origin copies are gone — photos
        // are served UNSIGNED/public via CDN (photos.module.ts), so without this a removed recipe's media
        // stays reachable until the cached object's TTL expires. ONE owner-prefix wildcard path, not one per
        // removed recipe: it costs the same single path regardless of how many recipes were removed, and
        // over-purging a KEPT recipe's edge cache is harmless — the object still lives at the S3 origin, so
        // the next request simply re-fetches and re-caches it (no data loss, no exposure). The archive
        // bucket is NOT invalidated — version snapshots are never served via CDN.
        //
        // Issued LAST, strictly AFTER both S3 sweeps — a CDN purge is a best-effort edge-cache hygiene
        // step, not data deletion, and it must never GATE data deletion. The archive bucket holds full
        // recipe-version snapshots (complete user PII) and has to be swept unconditionally. Putting the
        // invalidation between the two sweeps — the prior, incorrect order — meant a misconfigured or
        // cross-account distribution id (an `AccessDenied` that fails identically on every retry) would
        // throw before the archive sweep ever ran, permanently orphaning that bucket's PII on every
        // attempt up to the DLQ: a CDN misconfiguration turning into a GDPR-erasure failure. Ordering it
        // last means a CDN failure leaves only the bounded, self-healing edge-cache residual (the object's
        // TTL) — every real copy of the user's data is already gone by the time this call is reached.
        //
        // Issued on EVERY attempt, not gated on `deletedMedia > 0`: a retry (SQS redelivery after an
        // earlier attempt died before this call) must still submit the invalidation even though the media
        // sweep now finds nothing left to delete — the sweep is idempotent over an empty prefix, and a
        // wildcard invalidation costs the same ONE path regardless of retry count, so gating it here would
        // silently let a genuinely-failed-and-retried invalidation never get resent.
        //
        // A failure here still throws — exactly like a failed `sweepRecipeObjects` result — and is caught
        // below, recorded as a non-terminal error, and rethrown for SQS to redeliver. The job can never be
        // marked `completed` while the CDN purge REQUEST has not been successfully submitted, but — unlike
        // before this fix — that requirement no longer holds the ACTUAL data deletion hostage: both S3
        // sweeps have already run by the time this can fail. This stops short of confirming the
        // invalidation has PROPAGATED to every edge location (CreateInvalidation is asynchronous and can
        // take minutes; polling it to completion inside a single Lambda invocation is not how any other
        // step here works either) — see hazard-analysis.md's HAZ-051/067 mitigation text for the honest
        // residual this leaves.
        await cdn.invalidate(cdnPaths);

        await markErasureJobCompleted(db, job.id, removed, ownerId);

        logger.info('recipe account data erased', {
            ownerId,
            jobId: job.id,
            deletedMedia,
            deletedArchives,
        });
    } catch (thrown) {
        const error = withoutStatementParams(thrown);

        // A job that is no longer this run's gets no note: it would replace the sweeper's text, or mark a completed job.
        if (isErasureJobNotActiveError(error)) {
            logger.warn('account-erasure-worker: the erasure job cannot be acted on', {
                ownerId,
                during: error.during,
            });
        } else {
            try {
                await recordErasureJobError(db, job.id, error);
            } catch (annotationError) {
                // Best-effort telemetry: masking the real cause with the annotation's own failure would
                // send whoever is paged chasing the wrong error.
                logger.error('account-erasure-worker: could not record job error', {
                    ownerId,
                    jobId: job.id,
                    error: annotationError instanceof Error ? annotationError.message : String(annotationError),
                });
            }
        }

        throw error;
    }
};

/**
 * The test-principal reset path (ADR-0040): claim → registry re-check → purge rows → sweep BOTH buckets' owner
 * prefix → CDN purge → `completed`. The erasure path's "no false success" ordering, for the same reason: a
 * `completed` reset job releases the principal's write lock, so it must only ever mean the world is really empty.
 *
 * ⛔ **Only a QUEUED job authorizes a purge — where this path deliberately departs from erasure**, which also resumes a
 * `running` job. A test principal is live again the moment its reset completes — the next test run writes fixtures
 * straight away — so re-running the purge on a stale duplicate delivery would delete a RUNNING test's data out from
 * under it. A delivery that claims nothing but finds a row (completed, or abandoned to `failed` by the sweeper) is
 * therefore acknowledged as a no-op; one that finds no row at all is misrouted and FAILS, exactly as erasure's does.
 * A delivery that finds the job RUNNING is acknowledged the same way, for the same reason: another invocation owns the
 * purge, and a second one running beside it would reach the writes of a test run that starts after the first ends.
 *
 * @param message - The validated reset message.
 * @param buckets - Both object buckets.
 * @param cdn - The CDN invalidation port.
 * @throws {MisroutedErasureMessageError} When no reset job row exists for the principal in this database, or the
 *   registry does not name it — both refusals fail the delivery.
 * @sideEffect Deletes/updates RDS rows and S3 objects, invalidates the CDN, updates `test_reset_jobs`.
 */
const resetTestPrincipal = async (
    { ownerId }: TestPrincipalResetMessage,
    buckets: ErasureBuckets,
    cdn: CdnInvalidationPort,
): Promise<void> => {
    const db = getRecipeDb();
    const job = await claimTestResetJob(db, ownerId);

    if (!job) {
        if (await testResetJobExistsForUser(db, ownerId)) {
            logger.info(
                'account-erasure-worker: no QUEUED test reset for principal (running elsewhere, or finished) — ' +
                    'duplicate delivery acknowledged',
                { ownerId },
            );

            return;
        }

        logger.warn('account-erasure-worker: no test reset job for principal in this database — refusing to purge', {
            ownerId,
        });

        throw new MisroutedErasureMessageError(ownerId, 'test_reset_jobs');
    }

    try {
        // Defence in depth: the route checked the signed claim AND the registry; the worker re-checks the registry
        // it can see. Inside the try, so the refusal is recorded on the claimed job and retried to the DLQ.
        if (!(await isRegisteredTestPrincipal(db, ownerId))) {
            throw new MisroutedErasureMessageError(ownerId, 'test_principals');
        }

        await purgeTestPrincipalRows(db, ownerId);

        // Rows first, then BOTH buckets' whole owner prefix, then the CDN — for the reasons `eraseAccount` records:
        // real deletion never waits on an edge-cache purge. The purge keeps the principal's media key.
        const stored = await readOwnerMediaKey(db, ownerId);
        const ownerKey = ownerMediaKeyOf(ownerId, stored);
        const deletedMedia = await eraseOwnerObjects(s3, buckets.media, ownerId, ownerKey);
        const deletedArchives = await eraseOwnerObjects(s3, buckets.archive, ownerId, ownerKey);

        await cdn.invalidate(cdnMediaPaths(ownerId, stored));

        if (!(await markTestResetJobCompleted(db, job))) {
            // Not an error to record or a delivery to fail: the sweeper handed this claim to a newer delivery, which
            // owns the job now. Releasing or annotating it here would reach into that invocation's claim.
            logger.warn('account-erasure-worker: test reset purged, but a newer claim owns the job — not completing', {
                ownerId,
                jobId: job.id,
                attempts: job.attempts,
            });

            return;
        }

        logger.info('test principal reset', { ownerId, jobId: job.id, deletedMedia, deletedArchives });
    } catch (error) {
        try {
            await recordTestResetJobError(db, job, error);
        } catch (annotationError) {
            logger.error('account-erasure-worker: could not record test reset job error', {
                ownerId,
                jobId: job.id,
                error: annotationError instanceof Error ? annotationError.message : String(annotationError),
            });
        }

        throw error;
    }
};

const rawHandler: SQSHandler = async (event) => {
    // Both resolved up-front: discovering a missing archive bucket only at the second sweep would leave
    // the rows and the media already gone, with the version archives both unreachable and unswept.
    const buckets: ErasureBuckets = {
        media: requireEnv('RECIPE_MEDIA_BUCKET'),
        archive: requireEnv('RECIPE_ARCHIVE_BUCKET'),
    };
    // Built per invocation (not module-level like `s3`, which needs no dynamic config): the distribution
    // id is genuinely optional and stage-specific, and reading it lazily here — rather than once at
    // module import — keeps the env read ordinary and testable instead of tangled in ESM import-hoisting
    // timing. See `common/cdnInvalidation.ts` for the unset-id no-op contract.
    const cdn = createCloudFrontInvalidation({ distributionId: distributionIdFromEnv(process.env) });

    logger.info('account-erasure-worker invoked', { recordCount: event.Records.length });

    for (const record of event.Records) {
        await processRecord(record, buckets, cdn);
    }
};

/**
 * ⛔ WRAPPED, so a thrown error becomes a Sentry ISSUE rather than only a log line (plan U16).
 *
 * The log drain (U15) already carries this function's stdout to Sentry, and a forwarded log line is a log
 * line: it does not group, it carries no stack trace Sentry can symbolicate, and nothing alerts on it.
 * Errors and logs are different products, and only one of them pages anybody.
 *
 * ⚠️ Inert without a DSN — `withObservability` hands back the handler it was given — so local runs, the
 * unit suite and any stage whose parameter is unwritten behave exactly as before.
 */
initObservability();

export const handler = withObservability(rawHandler);
