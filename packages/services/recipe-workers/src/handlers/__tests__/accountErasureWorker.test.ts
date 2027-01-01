import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { S3Client } from '@aws-sdk/client-s3';
import type { SQSEvent } from 'aws-lambda';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { DrizzleQueryError, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { PRIVATE_ONLY_SOURCE_KEYS, pseudonymizedAuthorHandle } from '@kitchensink/recipe-core';

/**
 * T135-test — unit tests for the GDPR account-erasure worker (C-007 / D7).
 *
 * This is a right-to-erasure path, so these tests are written to FAIL if the erasure is subtly wrong,
 * not merely to demonstrate that it runs. The previous version of this spec pinned `eraseRecipeRows` as
 * "a no-op that resolves for any owner", which codified the stub as correct — a worker that deleted a
 * user's photos, reported success, and left every database row intact. Those assertions are gone.
 *
 * The load-bearing rules are pinned by RENDERING each `db.execute(sql\`…\`)` to real SQL via
 * {@link PgDialect} (the technique `recipes.dal.softDelete.test.ts` established) and asserting on the
 * predicate the database will actually evaluate. Return-value assertions cannot catch a dropped
 * `WHERE`, a `deleted_at` term outside the kept set's negation, or a missing clone-detach — rendering can.
 *
 * The rules pinned here, each of which is a real production failure if broken:
 *   - a deletion never keeps a recipe, private or public (data-model.md §Hard purge);
 *   - other owners' `cloned_from_id` pointers are NULLed BEFORE the delete, or the delete throws on the
 *     `recipes_cloned_from_id_fkey` NO ACTION constraint (verified against real Postgres 16);
 *   - both the media AND the version-archive bucket are swept (verticals-8);
 *   - DB rows go before S3 objects, and `completed` is written only after BOTH;
 *   - a failure never makes the job row terminal (see the `handler` describe for the full reasoning).
 */

// The module-level `new S3Client({})` in the worker resolves to this shared mock, so its `.send`
// is observable/controllable from the handler tests. The command classes echo their input so a
// test can introspect the exact List/Delete payloads without depending on the real SDK shapes.
const { s3Send } = vi.hoisted(() => ({ s3Send: vi.fn() }));

vi.mock('@aws-sdk/client-s3', () => ({
    // `function` (not arrow) so `new S3Client({})` at module scope is constructable under the mock.
    S3Client: vi.fn(function () {
        return { send: s3Send };
    }),
    ListObjectsV2Command: vi.fn(function (input: unknown) {
        return { command: 'ListObjectsV2', input };
    }),
    DeleteObjectsCommand: vi.fn(function (input: unknown) {
        return { command: 'DeleteObjects', input };
    }),
}));

const { getRecipeDb } = vi.hoisted(() => ({ getRecipeDb: vi.fn() }));
vi.mock('../../common/db.js', () => ({ getRecipeDb }));

// The module-level CDN adapter factory (HAZ-051/067/039) resolves to this shared mock, so the erasure
// worker's invalidation call is observable/controllable exactly like `s3Send` above. Mocked at the
// `common/cdnInvalidation.js` boundary (not `@aws-sdk/client-cloudfront`) — the ADAPTER's own real-vs-
// no-op branching is unit-tested in `common/__tests__/cdnInvalidation.test.ts`; this suite only needs to
// pin how the WORKER calls the port it is handed.
const { cdnInvalidate, createCloudFrontInvalidationMock } = vi.hoisted(() => ({
    cdnInvalidate: vi.fn().mockResolvedValue(undefined),
    createCloudFrontInvalidationMock: vi.fn(),
}));

// `distributionIdFromEnv` stays REAL: it is the deployed-stage refusal this suite asserts end to end (ADR-0064).
vi.mock('../../common/cdnInvalidation.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../common/cdnInvalidation.js')>()),
    createCloudFrontInvalidation: createCloudFrontInvalidationMock.mockImplementation(() => ({
        invalidate: cdnInvalidate,
    })),
}));

import { getRecipeDb as getRecipeDbMock } from '../../common/db.js';
import { logger } from '../../common/logger.js';
import {
    claimErasureJob,
    claimTestResetJob,
    eraseOwnerObjects,
    eraseRecipeRows,
    eraseRowsForJob,
    handler,
    isErasureJobNotActiveError,
    isInvalidErasureMessageError,
    isMisroutedErasureMessageError,
    isRegisteredTestPrincipal,
    markErasureJobCompleted,
    markTestResetJobCompleted,
    ownerIdPrefix,
    parseErasureMessage,
    purgeTestPrincipalRows,
    recordErasureJobError,
    recordTestResetJobError,
    sweepRecipeObjects,
    type RecipeSweepResult,
    testResetJobExistsForUser,
} from '../accountErasureWorker.js';
import {
    makeErasureEvent,
    makeErasureRecord,
    makeSqsRecord,
    makeTestPrincipalResetEvent,
} from '../__fixtures__/messages.js';

type TestHandler = (event: SQSEvent) => Promise<void>;
const runHandler = handler as unknown as TestHandler;

const asClient = (send: unknown): S3Client => ({ send }) as unknown as S3Client;

/** Build the object returned by an inspected List command call. */
const listInput = (call: unknown): { Bucket?: string; Prefix?: string; ContinuationToken?: string } =>
    (call as { input: { Bucket?: string; Prefix?: string; ContinuationToken?: string } }).input;

const deleteKeys = (call: unknown): string[] =>
    (call as { input: { Delete: { Objects: Array<{ Key: string }> } } }).input.Delete.Objects.map((o) => o.Key);

const commandName = (call: unknown): string => (call as { command: string }).command;

// ── The raw-SQL fake ──────────────────────────────────────────────────────────────────────────────

const dialect = new PgDialect();

/** One rendered statement: the SQL Postgres would receive, plus its bound parameters. */
interface RenderedStatement {
    readonly text: string;
    readonly params: readonly unknown[];
}

/**
 * Interleaved record of DB statements (`db:<sql>`) and S3 calls (`s3`), in the order they happened.
 *
 * Ordering here spans two different systems, so it cannot be asserted from either mock alone: "rows
 * before objects" and "completed only after both sweeps" are exactly the rules a one-sided call-order
 * check would miss.
 */
let timeline: string[] = [];

interface FakeDbControl {
    readonly db: NodePgDatabase<Record<string, never>>;
    /** Every statement passed to `execute`, in order, including those issued inside a transaction. */
    readonly statements: () => RenderedStatement[];
    /** Statements issued INSIDE a `db.transaction(...)` callback — the atomicity assertion. */
    readonly txStatements: () => RenderedStatement[];
    readonly enqueue: (...results: Array<{ rows: unknown[] }>) => void;
    /** Force the Nth `execute` (0-based, across all executes) to reject. */
    readonly failExecuteAt: (index: number, error: Error) => void;
    readonly transactionCount: () => number;
    /** How many `db.transaction(...)` callbacks rejected, outermost last. The fake cannot show the rollback itself. */
    readonly rejectedTransactions: () => number;
}

/**
 * A fake of the schema-less Drizzle handle this Lambda uses (`common/db.ts`): `execute(sql)` +
 * `transaction(cb)`. Statements are captured as `SQL` objects and rendered on demand, so assertions
 * describe the query the database evaluates rather than how Drizzle happened to compose it.
 */
function createFakeDb(): FakeDbControl {
    const captured: Array<{ sql: SQL; inTx: boolean }> = [];
    const results: Array<{ rows: unknown[] }> = [];
    const failures = new Map<number, Error>();
    let txDepth = 0;
    let transactions = 0;
    let executeCount = 0;
    let rejected = 0;

    const execute = (statement: SQL): Promise<{ rows: unknown[] }> => {
        const index = executeCount++;
        captured.push({ sql: statement, inTx: txDepth > 0 });
        timeline.push(`db:${dialect.sqlToQuery(statement).sql.replace(/\s+/g, ' ').trim()}`);

        const failure = failures.get(index);

        if (failure) {
            return Promise.reject(failure);
        }

        return Promise.resolve(results.shift() ?? { rows: [] });
    };

    const db: Record<string, unknown> = {
        execute,
        transaction: async (callback: (tx: unknown) => Promise<unknown>): Promise<unknown> => {
            transactions += 1;
            txDepth += 1;

            try {
                return await callback(db);
            } catch (error) {
                rejected += 1;
                throw error;
            } finally {
                txDepth -= 1;
            }
        },
    };

    const render = (entry: { sql: SQL }): RenderedStatement => {
        const { sql: text, params } = dialect.sqlToQuery(entry.sql);

        // Collapse the template's indentation so assertions read as one line of SQL.
        return { text: text.replace(/\s+/g, ' ').trim(), params };
    };

    return {
        db: db as unknown as NodePgDatabase<Record<string, never>>,
        statements: (): RenderedStatement[] => captured.map(render),
        txStatements: (): RenderedStatement[] => captured.filter((entry) => entry.inTx).map(render),
        enqueue: (...r: Array<{ rows: unknown[] }>): void => {
            results.push(...r);
        },
        failExecuteAt: (index: number, error: Error): void => {
            failures.set(index, error);
        },
        transactionCount: (): number => transactions,
        rejectedTransactions: (): number => rejected,
    };
}

// Real app-user ids are ULIDs (identity mints them via ulidx); the erasure message boundary now enforces
// that, so every owner id that flows through parseErasureMessage/handler must be a VALID 26-char ULID.
const OWNER = '01JQ8N2X4RBV6WK3ZT5Y7A9C0P';
const OWNER_2 = '01JQ8N2X4RBV6WK3ZT5Y7A9C1Q';

/** The kept-set negation as rendered: a held or deleted recipe is not "truly public" (ADR-0105). Exact text, no regex. */
const OWNER_ONLY_TEXT = (first: number, second: number): string =>
    `owner_id = $${String(first)} AND NOT (visibility = 'public' AND status = 'published' AND deleted_at IS NULL AND NOT recipe_held_from_readers(recipes, $${String(second)}::jsonb))`;
/** The donate-flip as rendered: ONE held term replaces the private-only, evidence and correction-hold terms. */
const FLIP_TEXT =
    "UPDATE recipes SET visibility = 'public', status = 'published', updated_at = now() WHERE id IN (SELECT jsonb_array_elements_text($1::jsonb)::uuid) AND owner_id = $2 AND deleted_at IS NULL AND NOT recipe_holds_private_food(id) AND NOT recipe_held_from_readers(recipes, $3::jsonb) AND NOT recipe_needs_statement(id) AND NOT recipe_is_from_person(id) AND source_record_id IS NULL";

beforeEach(() => {
    vi.clearAllMocks();
    timeline = [];
    // An UNDEPLOYED stage for the whole file: without a distribution id the CDN purge is a logged no-op here, and
    // the deployed-stage refusal is asserted explicitly where it belongs (ADR-0064).
    process.env['STAGE'] = 'test';
});

afterEach(() => {
    delete process.env['STAGE'];
});

/**
 * How many statements one {@link eraseRecipeRows} call issues, and where its recipe DELETE sits — MEASURED from the function
 * itself, because the fake serves one positional queue and a hand-kept count silently starves the next statement.
 */
async function measureErase(): Promise<{ count: number; deleteAt: number }> {
    const probe = createFakeDb();

    await eraseRecipeRows(probe.db, OWNER, []);
    const statements = probe.statements();
    const deleteAt = statements.findIndex((statement) => /^delete from recipes/i.test(statement.text));

    expect(deleteAt, 'the probe saw no recipe DELETE').toBeGreaterThan(-1);

    return { count: statements.length, deleteAt };
}

/** The job UPDATE as rendered: ids and media keys are ADDED to what the job holds, never written over it. */
const ADD_TO_LIST_TEXT =
    "UPDATE account_erasure_jobs SET removed_recipe_ids = COALESCE(removed_recipe_ids, '[]'::jsonb) || $1::jsonb, removed_media_keys = COALESCE( removed_media_keys, (SELECT jsonb_object_agg(e.id, 'null'::jsonb) FROM jsonb_array_elements_text(removed_recipe_ids) AS e(id)), '{}'::jsonb) || $2::jsonb, updated_at = now() WHERE owner_id = $3 AND status IN ('queued', 'running')";

/** The read of what every erasure of a cook deleted, as rendered. */
const READ_RECORDS_TEXT =
    'SELECT job.removed_recipe_ids, job.removed_media_keys, cook.media_key AS owner_media_key FROM account_erasure_jobs AS job LEFT JOIN owner_media_keys AS cook ON cook.owner_id = job.owner_id WHERE job.owner_id = $1';

/** Version 4 UUIDs for the media keys a fake returns. */
const OWNER_MEDIA_KEY = '6f1c2b7a-3d4e-4f5a-9b6c-7d8e9f0a1b2c';
const RECIPE_MEDIA_KEY = '0a9b8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d';

/** A row the recipe DELETE returns. */
const deletedRow = (id: string): { id: string; media_key: string } => ({ id, media_key: RECIPE_MEDIA_KEY });

/** Index in the {@link timeline} of the first entry matching `pattern`, or -1. */
const timelineIndex = (pattern: RegExp): number => timeline.findIndex((entry) => pattern.test(entry));

describe('ownerIdPrefix', () => {
    it('namespaces media under recipes/<ownerId>/', () => {
        expect(ownerIdPrefix('01JOWNER')).toBe('recipes/01JOWNER/');
    });

    it('embeds the owner id verbatim so distinct owners never share a prefix', () => {
        expect(ownerIdPrefix('a')).not.toBe(ownerIdPrefix('b'));
        expect(ownerIdPrefix('a')).toContain('a');
    });
});

describe('parseErasureMessage', () => {
    it('shapes a valid SQS body into a typed erasure message', () => {
        const record = makeErasureRecord({ ownerId: OWNER, requestedAt: '2026-07-10T12:00:00.000Z' });

        expect(parseErasureMessage(record)).toEqual({ ownerId: OWNER, requestedAt: '2026-07-10T12:00:00.000Z' });
    });

    it('throws when the body is not valid JSON (poison message surfaces, not silently swallowed)', () => {
        expect(() => parseErasureMessage(makeSqsRecord('{not json'))).toThrow(SyntaxError);
    });

    // An ownerId that is absent, blank, or not a string is the worst-case input for THIS worker: it is
    // not a crash, it is a SILENT FALSE ERASURE. `ownerIdPrefix('')` is `recipes//`, which matches no
    // real key, and `DELETE ... WHERE owner_id = ''` matches no row — so an unvalidated blank owner sweeps
    // nothing, deletes nothing, and marks the job `completed`. The job row would then assert to a
    // regulator that the user's data was erased when nothing was touched. Rejecting at the boundary is
    // what keeps "completed" honest.
    it.each([
        ['absent', {}],
        ['null', { ownerId: null }],
        ['blank', { ownerId: '' }],
        ['whitespace only', { ownerId: '   ' }],
        ['not a string', { ownerId: 12345 }],
        // Defense in depth (U3): the owner id feeds the S3 prefix and the SQL predicate, so the message
        // boundary rejects anything that is not a strict ULID — the format identity actually mints. A
        // hostile or malformed id can never reach the sweep. (Not exploitable today — the trailing-slash
        // prefix already contains the blast radius — but this hardens the most destructive path against any
        // future, less-trustworthy producer.)
        ['a path traversal', { ownerId: '..' }],
        ['the bucket prefix itself', { ownerId: 'recipes/' }],
        ['a leading slash', { ownerId: '/01JQ8N2X4RBV6WK3ZT5Y7A9C0P' }],
        ['a non-ULID slug', { ownerId: 'owner-1' }],
        ['a ULID with an invalid Crockford char (O)', { ownerId: '01J0000000000000000000OWN0' }],
        ['too short to be a ULID', { ownerId: '01JQ8N2X4R' }],
    ])('rejects a message whose ownerId is %s rather than reporting a false erasure', (_label, body) => {
        const record = makeSqsRecord(JSON.stringify({ requestedAt: '2026-07-10T12:00:00.000Z', ...body }));

        expect(() => parseErasureMessage(record)).toThrow(/ownerId/);
    });

    it('raises an InvalidErasureMessageError its type guard recognises', () => {
        try {
            parseErasureMessage(makeSqsRecord(JSON.stringify({ ownerId: '' })));
            expect.unreachable('parseErasureMessage must reject a blank ownerId');
        } catch (error) {
            expect(isInvalidErasureMessageError(error)).toBe(true);
        }
    });

    it('does not confuse an unrelated error for an InvalidErasureMessageError', () => {
        expect(isInvalidErasureMessageError(new Error('nope'))).toBe(false);
    });
});

describe('eraseRecipeRows (CR-002 / U3 — SCOPED, owner-only erasure)', () => {
    // Real recipe ids (UUID-shaped) the removed-set SELECT resolves to. These drive the scoped detach,
    // delete, and the caller's per-recipe S3 sweep.
    const REMOVED_A = '00000000-0000-4000-8000-0000000000d1';
    const REMOVED_B = '00000000-0000-4000-8000-0000000000d2';
    const DONATE_1 = '00000000-0000-4000-8000-00000000cd01';

    let deleteAt = 0;

    beforeAll(async () => {
        ({ deleteAt } = await measureErase());
    });

    /** Seed the fake DB so the recipe DELETE returns these ids. */
    const seedRemoved = (control: FakeDbControl, ...ids: string[]): void => {
        for (let i = 0; i < deleteAt; i += 1) {
            control.enqueue({ rows: [] });
        }

        control.enqueue({ rows: ids.map(deletedRow) });
    };

    it('runs every statement inside ONE transaction so a crash cannot half-erase', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        expect(control.transactionCount()).toBe(1);
        // Every statement must be inside it: detaching a clone pointer and then failing to delete the
        // source would strip a NON-requesting user's provenance permanently, for nothing.
        expect(control.txStatements()).toHaveLength(control.statements().length);
        expect(control.statements().length).toBeGreaterThan(0);
    });

    it('flips DONATED recipes to BOTH public AND published, scoped to the owner (U3b)', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, [DONATE_1]);

        const flip = control.statements().find((s) => /update recipes set visibility/i.test(s.text));

        // BOTH columns — a visibility-only flip would leave a donated DRAFT owner-only (still removed), so
        // this is the mutation that must fail if publish is dropped.
        expect(flip?.text).toMatch(/visibility = 'public'/i);
        expect(flip?.text).toMatch(/status = 'published'/i);
        // Scoped to the owner's own recipes: an election id the caller does not own is a no-op, never a way
        // to publish someone else's recipe. The election binds as one jsonb param (no array list-expansion).
        expect(flip?.text).toMatch(/id in \(select jsonb_array_elements_text\(\$\d::jsonb\)::uuid\)/i);
        expect(flip?.text).toMatch(/and owner_id = \$\d/i);
        // The election, the owner, and (ADR-0089) the private-only keys the flip must not match.
        expect(flip?.params).toEqual([JSON.stringify([DONATE_1]), OWNER, JSON.stringify(PRIVATE_ONLY_SOURCE_KEYS)]);
    });

    it('⛔ donates an elected recipe ONLY if it holds no private food: a dead author’s private foods stay unreferenced (ADR-0029 section 6)', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, [DONATE_1]);

        const flip = control.statements().find((s) => /update recipes set visibility/i.test(s.text));

        // The database's own rule (migration 0064), not a second copy of it: an elected recipe that holds a private
        // food is not flipped, so it joins the removed set and the author's private foods are deleted with it.
        expect(flip?.text).toMatch(/and not recipe_holds_private_food\(id\)/i);
    });

    it('⛔ donates an elected recipe ONLY if it is not private-only: a book, a paid-site recipe or a web copy is removed, never made public (ADR-0089)', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, [DONATE_1]);

        const flip = control.statements().find((s) => /update recipes set visibility/i.test(s.text));

        // recipe-core's private-only keys, derived from `privateRuleOf` and BOUND as one parameter: no rule text is copied
        // here, and nothing is spliced into the statement. The flip makes a recipe public, and a private-only recipe may
        // never be, so it joins the removed set like one that holds a private food.
        // Rewritten for ADR-0105 (qse TEST-CHANGE): the private-only label term is now inside the ONE read function, which
        // the flip calls with the same bound keys; no rule text or key list is copied in this statement.
        expect(flip?.text).toBe(FLIP_TEXT);
        expect(flip?.params).toEqual([JSON.stringify([DONATE_1]), OWNER, JSON.stringify(PRIVATE_ONLY_SOURCE_KEYS)]);
    });

    it('⛔ donates an elected recipe ONLY if the evidence rule does not hold it: a source once stated is never made public', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, [DONATE_1]);

        const flip = control.statements().find((s) => /update recipes set visibility/i.test(s.text));

        // The database's own evidence rule (migration 0086), not a copy of it: the same shape as `recipe_holds_private_food`.
        // Rewritten for ADR-0105 (qse TEST-CHANGE): the evidence rule and the correction hold (migration 0092; its CHECK was dropped
        // in 0099) are two terms of `recipe_held_from_readers`, which the flip calls.
        expect(flip?.text).toBe(FLIP_TEXT);
        expect(flip?.text).not.toMatch(/recipe_holds_third_party_source|source_correction_hold/i);
        // …and it adds no parameter: the election, the owner and the private-only keys are still the whole list.
        expect(flip?.params).toEqual([JSON.stringify([DONATE_1]), OWNER, JSON.stringify(PRIVATE_ONLY_SOURCE_KEYS)]);
    });

    it('⛔ donates an elected recipe ONLY if the cook has no statement owed: a pasted recipe never said to be theirs is not made public', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, [DONATE_1]);

        const flip = control.statements().find((s) => /update recipes set visibility/i.test(s.text));

        // The database's own statement rule (migration 0087), not a copy of it, like the evidence rule beside it.
        expect(flip?.text).toMatch(/and not recipe_needs_statement\(id\)/i);
        // …and "from another person" (migration 0087, ADR-0095): a donation would publish a recipe the cook said is not theirs.
        expect(flip?.text).toMatch(/and not recipe_is_from_person\(id\)/i);
        // Rewritten for ADR-0105 (qse TEST-CHANGE): the held term (evidence, hold, private-only label) is the one function.
        expect(flip?.text).toBe(FLIP_TEXT);
        // …and it adds no parameter: the election, the owner and the private-only keys are still the whole list.
        expect(flip?.params).toEqual([JSON.stringify([DONATE_1]), OWNER, JSON.stringify(PRIVATE_ONLY_SOURCE_KEYS)]);
    });

    it('computes the removed set as the owner’s recipes NOT in the kept set, and returns the ids it deleted', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        const removal = control.statements().find((s) => /^delete from recipes/i.test(s.text));

        // The removed set is the negation of the kept set. Scoping by visibility alone (dropping the status axis) would
        // wrongly SPARE a public-visibility DRAFT — leaving it orphaned under an erased owner.
        // ADR-0105: a recipe held from readers is not truly public, so it is in the removed set (qse TEST-CHANGE).
        expect(removal?.text).toBe(`DELETE FROM recipes WHERE ${OWNER_ONLY_TEXT(1, 2)} RETURNING id, media_key`);
        expect(removal?.params).toEqual([OWNER, JSON.stringify(PRIVATE_ONLY_SOURCE_KEYS)]);
        // The ids come from the delete itself: a SELECT of their own could see other rows than the delete does.
        expect(control.statements().some((s) => /^select id from recipes/i.test(s.text))).toBe(false);
    });

    it('adds the ids that the DELETE returned to the job’s list, after the delete and in its transaction', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A, REMOVED_B);

        await eraseRecipeRows(control.db, OWNER, []);

        const statements = control.txStatements();
        const removal = statements.findIndex((s) => /^delete from recipes/i.test(s.text));
        const persist = statements.findIndex((s) =>
            /^update account_erasure_jobs set removed_recipe_ids/i.test(s.text),
        );

        expect(persist).toBeGreaterThan(removal);
        expect(statements[persist]?.text).toBe(ADD_TO_LIST_TEXT);
        expect(statements[persist]?.params).toEqual([
            JSON.stringify([REMOVED_A, REMOVED_B]),
            JSON.stringify({ [REMOVED_A]: RECIPE_MEDIA_KEY, [REMOVED_B]: RECIPE_MEDIA_KEY }),
            OWNER,
        ]);
    });

    it('saves an EMPTY list too, so a cook with nothing to remove still has one', async () => {
        const control = createFakeDb();
        seedRemoved(control);

        await eraseRecipeRows(control.db, OWNER, []);

        const persist = control.statements().find((s) => /set removed_recipe_ids/i.test(s.text));

        expect(persist?.params).toEqual(['[]', '{}', OWNER]);
    });

    it('returns the removed id set', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A, REMOVED_B);

        const result = await eraseRecipeRows(control.db, OWNER, []);

        expect(result.removedRecipeIds).toEqual([REMOVED_A, REMOVED_B]);
    });

    it('deletes the erasing user’s ratings on OTHER users’ recipes (CR-001 — unchanged)', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        // recipe_ratings.recipe_id CASCADEs, so ratings on the owner's OWN recipes go with those recipes —
        // but the owner's ratings on everyone ELSE's (surviving) recipes cascade from nothing and would
        // survive erasure. This scoped delete removes them; the statement-level aggregate trigger re-derives
        // each survivor's average/count off the back of it. NO manual aggregate write (trigger-only columns).
        const del = control.statements().find((s) => /delete from recipe_ratings/i.test(s.text));

        expect(control.statements().filter((s) => /delete from recipe_ratings/i.test(s.text))).toHaveLength(1);
        expect(del?.text).toMatch(/delete from recipe_ratings where user_id = \$\d/i);
        expect(del?.params).toEqual([OWNER]);

        // Re-verify the CR-001 invariant survives the rebuild: application code NEVER writes the aggregate.
        for (const statement of control.statements()) {
            expect(statement.text).not.toMatch(/update recipes set (average_rating|rating_count)/i);
            expect(statement.text).not.toMatch(/(average_rating|rating_count) =/i);
        }
    });

    it('detaches SURVIVORS pointing at removed recipes BEFORE the delete (NO ACTION FK)', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        const statements = control.statements();
        const detachIndex = statements.findIndex((s) => /update recipes set cloned_from_id = null/i.test(s.text));
        const deleteIndex = statements.findIndex((s) => /^delete from recipes where/i.test(s.text));

        expect(detachIndex).toBeGreaterThanOrEqual(0);
        expect(deleteIndex).toBeGreaterThanOrEqual(0);
        // `recipes.cloned_from_id -> recipes.id` is ON DELETE NO ACTION and not deferrable — so a survivor
        // still pointing at a removed recipe makes the delete throw `recipes_cloned_from_id_fkey`. Detach
        // must run first.
        expect(detachIndex).toBeLessThan(deleteIndex);
    });

    // 0090: every attestation row of the account is kept, so the account moves to the erasure token BEFORE any recipe is
    // deleted, for the account's rows as a whole and not only the rows of a recipe that survives.
    it('moves the account of EVERY attestation row to the erasure token BEFORE the recipe delete, keyed on the account alone', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        const statements = control.statements();
        const swapIndex = statements.findIndex((s) =>
            /^update recipe_statement_attestations\s+set account_id/i.test(s.text),
        );
        const deleteIndex = statements.findIndex((s) => /^delete from recipes where/i.test(s.text));

        expect(swapIndex).toBeGreaterThanOrEqual(0);
        expect(swapIndex).toBeLessThan(deleteIndex);
        // Keyed on the account, with no join to a recipe: a removed recipe's rows are moved too.
        expect(statements[swapIndex]?.text).toMatch(/where account_id = \$\d$/i);
        expect(statements[swapIndex]?.text).not.toMatch(/\bfrom recipes\b|\bjoin\b|\bin \(select/i);
        expect(statements[swapIndex]?.params).toEqual([expect.stringMatching(/^erased_[0-9a-f]{32}$/), OWNER]);
    });

    // 0092: a staff account's correction records are kept, relabelled to the same token as its statement records.
    it('moves the actor of every source-correction record to the erasure token BEFORE the recipe delete, and never deletes one', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        const statements = control.statements();
        const swapIndex = statements.findIndex((s) =>
            /^update recipe_source_corrections\s+set actor_account_id/i.test(s.text),
        );

        expect(swapIndex).toBeGreaterThanOrEqual(0);
        expect(swapIndex).toBeLessThan(statements.findIndex((s) => /^delete from recipes where/i.test(s.text)));
        expect(statements[swapIndex]?.text).toMatch(/where actor_account_id = \$\d$/i);
        expect(statements[swapIndex]?.params).toEqual([expect.stringMatching(/^erased_[0-9a-f]{32}$/), OWNER]);
        expect(statements.some((s) => /delete from recipe_source_corrections/i.test(s.text))).toBe(false);
    });

    // 0100: a staff hold clear names its actor, and that name is relabelled the same way.
    it('moves the actor of every hold-clear record to the erasure token BEFORE the recipe delete, and never deletes one', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        const statements = control.statements();
        const swapIndex = statements.findIndex((s) =>
            /^update recipe_source_hold_clears\s+set actor_account_id/i.test(s.text),
        );

        expect(swapIndex).toBeGreaterThanOrEqual(0);
        expect(swapIndex).toBeLessThan(statements.findIndex((s) => /^delete from recipes where/i.test(s.text)));
        expect(statements[swapIndex]?.text).toMatch(/where actor_account_id = \$\d$/i);
        expect(statements[swapIndex]?.params).toEqual([expect.stringMatching(/^erased_[0-9a-f]{32}$/), OWNER]);
        expect(statements.some((s) => /delete from recipe_source_hold_clears/i.test(s.text))).toBe(false);
    });

    it('scopes the clone-detach to the REMOVED set and guards SURVIVORS (id NOT IN removed), not owner_id', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A, REMOVED_B);

        await eraseRecipeRows(control.db, OWNER, []);

        const detach = control.statements().find((s) => /cloned_from_id = null/i.test(s.text));

        expect(control.statements().filter((s) => /cloned_from_id = null/i.test(s.text))).toHaveLength(1);
        // Detach exactly the SURVIVORS whose source is being removed: `cloned_from_id IN removed` AND the
        // referencing row is itself NOT removed (`id NOT IN removed`). This is the mutation-critical pin:
        // the survivor guard MUST be `id NOT IN removed`, NOT `owner_id <> ownerId` — because a DONATED
        // clone (kept) of the owner's OWN removed recipe would be missed by an owner-id guard and the delete
        // would then FK-fail. Both sides key on the identical owner-only predicate.
        expect(detach?.text).toMatch(/cloned_from_id in \(select id from recipes where owner_id = \$\d/i);
        expect(detach?.text).toMatch(/id not in \(select id from recipes where owner_id = \$\d/i);
        expect(detach?.text).toBe(
            `UPDATE recipes SET cloned_from_id = NULL, updated_at = now() WHERE cloned_from_id IN (SELECT id FROM recipes WHERE ${OWNER_ONLY_TEXT(1, 2)}) AND id NOT IN (SELECT id FROM recipes WHERE ${OWNER_ONLY_TEXT(3, 4)})`,
        );
        expect(detach?.text).not.toMatch(/owner_id <>/i);
        const keys = JSON.stringify(PRIVATE_ONLY_SOURCE_KEYS);

        expect(detach?.params).toEqual([OWNER, keys, OWNER, keys]);
    });

    it('deletes the removed set by the two-axis owner-only predicate, NOT owner-wide', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A, REMOVED_B);

        await eraseRecipeRows(control.db, OWNER, []);

        const del = control.statements().find((s) => /^delete from recipes where/i.test(s.text));

        expect(control.statements().filter((s) => /^delete from recipes where/i.test(s.text))).toHaveLength(1);
        // Scoped by the SAME predicate that defines the removed set (post-flip) — the mutation
        // that preserves truly-public + donated recipes. A plain `DELETE ... WHERE owner_id` (the OLD
        // behaviour) would drop the NOT-the-kept-set guard and delete the KEPT recipes too.
        expect(del?.text).toMatch(/delete from recipes where owner_id = \$\d/i);
        expect(del?.text).toBe(`DELETE FROM recipes WHERE ${OWNER_ONLY_TEXT(1, 2)} RETURNING id, media_key`);
        expect(del?.params).toEqual([OWNER, JSON.stringify(PRIVATE_ONLY_SOURCE_KEYS)]);
        // The exact text also places `deleted_at` INSIDE the negation: beside it, a deleted private recipe (and its
        // cascade) would stay behind while the job reports success (data-model.md §Hard purge).
    });

    it('deletes ALL the owner’s collections (U3c — unchanged)', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        const del = control.statements().find((s) => /delete from collections/i.test(s.text));

        expect(control.statements().filter((s) => /delete from collections/i.test(s.text))).toHaveLength(1);
        expect(del?.text).toMatch(/delete from collections where owner_id = \$\d/i);
        expect(del?.params).toEqual([OWNER]);
    });

    it('scrubs the author_handle on KEPT rows to the pseudonym AFTER the delete (U3b residue)', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        const statements = control.statements();
        const scrub = statements.find((s) => /update recipes set author_handle/i.test(s.text));
        const scrubIndex = statements.findIndex((s) => /update recipes set author_handle/i.test(s.text));
        const deleteIndex = statements.findIndex((s) => /^delete from recipes where/i.test(s.text));

        // Scrubbed to the deterministic ULID-derived pseudonym, on the owner's remaining (KEPT) rows that
        // still carry a cleartext handle OR username. Mutation: leaving cleartext, or fabricating a handle on a
        // NULL-handle row (the CASE), both fail here. The username is CLEARED, never pseudonymized (plan
        // 2026-10-15-010 D10): `user_<ULID>` is a legal Clerk username.
        expect(scrub?.text).toMatch(/set author_handle = case when author_handle is null then null else \$\d end/i);
        expect(scrub?.text).toMatch(/author_username = null/i);
        expect(scrub?.text).toMatch(
            /where owner_id = \$\d and \(author_handle is not null or author_username is not null\)/i,
        );
        expect(scrub?.params[0]).toBe(`user_${OWNER}`);
        expect(scrub?.params[1]).toBe(OWNER);
        // AFTER the delete, so only KEPT rows remain when the scrub runs (removed rows are already gone).
        expect(deleteIndex).toBeGreaterThanOrEqual(0);
        expect(scrubIndex).toBeGreaterThan(deleteIndex);
    });

    it('pseudonymizes a CLONE’s frozen source_owner_handle BEFORE the collection delete nulls its pointer', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        const statements = control.statements();
        const scrubIndex = statements.findIndex((s) => /update collections set source_owner_handle/i.test(s.text));
        const deleteIndex = statements.findIndex((s) => /delete from collections/i.test(s.text));
        const scrub = statements[scrubIndex];

        // ⚠️ Narrowed, never optional-chained: `expect(scrub?.text)` passes vacuously when the statement was
        // never issued, which is the entire defect this case exists for.
        if (scrub === undefined) {
            throw new Error('the clone-provenance handle sweep was not issued');
        }

        expect(scrub.text).toMatch(/set source_owner_handle = \$\d/i);
        // ⛔ Keyed on the SOURCE POINTER, never on the handle VALUE. `author_handles.display_name` is
        // identity's `profiles.displayName` and is not unique, so a value match would rewrite a bystander's
        // provenance for an unrelated owner who shares a display name.
        expect(scrub.text).toMatch(/source_collection_id in \(select id from collections where owner_id = \$\d\)/i);
        expect(scrub.text).not.toMatch(/where source_owner_handle = \$/i);
        expect(scrub.params[0]).toBe(`user_${OWNER}`);
        expect(scrub.params[1]).toBe(OWNER);
        // ⛔ BEFORE the collection delete. `source_collection_id` is ON DELETE SET NULL, so running after it
        // would key on a pointer the same transaction had just erased and reach nothing.
        expect(deleteIndex).toBeGreaterThanOrEqual(0);
        expect(scrubIndex).toBeLessThan(deleteIndex);
    });

    it('scrubs the editor_handle on a KEPT recipe’s surviving versions, keyed as the sync worker keys it', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        const statements = control.statements();
        const scrubIndex = statements.findIndex((s) => /update recipe_versions set editor_handle/i.test(s.text));
        const deleteIndex = statements.findIndex((s) => /^delete from recipes where/i.test(s.text));
        const scrub = statements[scrubIndex];

        if (scrub === undefined) {
            throw new Error('the editor-handle residue sweep was not issued');
        }

        // The same pseudonym as `recipes.author_handle` — one derivation, so a kept recipe and its version
        // history name the same stranger.
        expect(scrub.text).toMatch(/editor_username = null/i);
        expect(scrub.text).toMatch(
            /where created_by = \$\d and \(editor_handle is not null or editor_username is not null\)/i,
        );
        expect(scrub.params[0]).toBe(`user_${OWNER}`);
        expect(scrub.params[1]).toBe(OWNER);
        // AFTER the recipe delete: a REMOVED recipe's versions go with the cascade, so only the KEPT ones
        // are still here to scrub.
        expect(deleteIndex).toBeGreaterThanOrEqual(0);
        expect(scrubIndex).toBeGreaterThan(deleteIndex);
    });

    /**
     * REPLACES "deletes the author_handles read-model row" (migration 0056). A deleted row cannot refuse a late
     * handle-sync snapshot — the upsert's stale guard compares against a row, and with none the INSERT branch
     * wrote the real name back over the pseudonym. The row is TOMBSTONED instead, and FIRST, so erasure and
     * handle-sync take the `author_handles` lock before the `recipes` locks (one order for both transactions).
     */
    it('⛔ TOMBSTONES the author_handles row as the FIRST statement, and never deletes it (0056)', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        const [first] = control.statements();

        // An unconditional upsert: a never-synced user has no row to update, and still needs the fence.
        expect(first?.text).toMatch(/^\s*insert into author_handles\b/i);
        expect(first?.text).toMatch(/on conflict \(user_id\) do update/i);
        // The tombstone carries the pseudonym kept recipes carry, NO username, and the erased marker…
        expect(first?.text).toMatch(/values \(\$1, \$2, null, now\(\), now\(\)\)/i);
        expect(first?.text).toMatch(/username = null/i);
        expect(first?.text).toMatch(/erased_at = coalesce\(author_handles\.erased_at, excluded\.erased_at\)/i);
        expect(first?.params).toEqual([OWNER, pseudonymizedAuthorHandle(OWNER)]);
        // …and the row is never deleted: that is what let a late snapshot take the INSERT branch.
        expect(control.statements().filter((s) => /delete from author_handles/i.test(s.text))).toHaveLength(0);
    });

    it('the tombstone replays idempotently — a re-run keeps the FIRST erased_at', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        // COALESCE(existing, new): a retried or replayed erasure must not move the marker forward.
        expect(control.statements()[0]?.text).toMatch(/coalesce\(author_handles\.erased_at/i);
    });

    /**
     * ⛔ NINE ASSERTIONS STOOD HERE AND WERE REPLACED BY THE TWO BELOW — owner ruling 2026-08-25, ADR-0027.
     *
     * They pinned the SQL of sweep steps 10, 11 and 12: that `ingredient_resolution_mappings` was retired and
     * stripped of `author_id`/`source_phrase`, that `ingredient_resolution_memos` and
     * `ingredient_parse_corrections` were de-identified rather than deleted, that each moved its two columns
     * in ONE statement, that each keyed on the owner as a bound parameter, and that each ran inside the one
     * erasure transaction. Migration 0033 removed all three statements, so every one of those assertions was
     * about SQL that no longer exists.
     *
     * ⛔ Their coverage INVERTS rather than disappearing, and the inverse is the assertion that matters now.
     * The old suite could only fail if a sweep were removed; this one fails if a sweep is ADDED. That is the
     * live risk after a reversal — the tables still carry a `user_id`, `erasureSweepCoverage.test.ts` used to
     * demand a sweep for exactly that reason, and the obvious "fix" for a reader who has not read the ADR is
     * to put the statements back. A comment saying "do not restore this" is a convention; a red test is a
     * fact.
     *
     * ⚠️ What is genuinely NOT re-homed: the owner-parameterization claims those tests carried for these
     * three statements. They were properties OF statements that are gone. The same property is asserted for
     * every surviving statement by its own case above, and repo-wide by `rawSqlParameterization.test.ts`.
     */
    it('⛔ issues NO statement against the ingredient knowledge base — no sweep targets a phrase', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        const statements = control.statements();

        // ⚠️ Non-vacuity FIRST. `every` over an empty list is `true`, so a `createFakeDb` that recorded
        // nothing would report this suite green while proving nothing at all.
        expect(statements.length).toBeGreaterThan(5);

        for (const table of [
            'ingredient_resolution_mappings',
            'ingredient_resolution_memos',
            'ingredient_parse_corrections',
        ]) {
            expect(
                statements.filter((s) => new RegExp(table, 'i').test(s.text)),
                `${table} is retained by owner ruling 2026-08-25 (ADR-0027) — its user_id is a distinct-user ` +
                    'counter and an authorization predicate, not an erasure predicate',
            ).toEqual([]);
        }
    });

    it('⛔ leaves the phrase columns alone — nothing NULLs source_phrase or source_line', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        const statements = control.statements();

        expect(statements.length).toBeGreaterThan(5);

        // ⛔ Column-level, not table-level, because that is the shape a re-introduction would take: a new
        // sweep would more likely arrive as a phrase-nulling `SET` inside an existing statement than as a
        // whole new `UPDATE` against a table this suite already forbids.
        for (const statement of statements) {
            expect(statement.text).not.toMatch(/source_phrase\s*=\s*NULL/i);
            expect(statement.text).not.toMatch(/source_line\s*=\s*NULL/i);
        }
    });

    it('deletes the private-food BINDING only behind the owner + unreferenced predicates, and NEVER a line', async () => {
        // REWRITTEN for migration 0051, and the catastrophic statement it forbids has MOVED. The
        // private-food subject is now `food_lookups`; `ingredients` is THE RECIPE LINE, so a bare
        // `DELETE FROM ingredients` here would no longer remove shared catalog rows — it would delete
        // EVERY COOK'S RECIPE LINES. Lines die by cascade from `recipes`, and this sweep must issue no
        // delete against them at all. Both halves are asserted below.
        //
        // The behavioural half (referenced bindings survive, `food_owner_id` intact) is proven against a
        // real database in `privateFoodErasure.integration.test.ts`.
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        const bindings = control.statements().filter((statement) => /delete from food_lookups\b/i.test(statement.text));

        expect(bindings).toHaveLength(1);
        expect(bindings[0]?.text).toMatch(/food_owner_id\s*=\s*\$\d/i);
        expect(bindings[0]?.text).toMatch(/not exists/i);
        expect(bindings[0]?.text).toMatch(/from ingredients i where i\.food_lookup_id = fl\.id/i);
        expect(bindings[0]?.params).toContain(OWNER);

        // ⛔ AND NOTHING DELETES A LINE DIRECTLY. The one statement above is a `DELETE FROM food_lookups`
        // whose `NOT EXISTS` only READS `ingredients`, so the predicate is anchored to the statement's
        // subject rather than to any mention of the word — a `/ingredients/` match would find the subquery
        // and pass while a real `DELETE FROM ingredients` sat beside it.
        const lines = control.statements().filter((statement) => /^\s*delete from ingredients\b/i.test(statement.text));

        expect(lines).toEqual([]);
        // The control for that absence: the same shape of predicate DOES match a delete this sweep issues,
        // so an empty result above is a real absence and not a regex that matches nothing.
        expect(
            control.statements().filter((statement) => /^\s*delete from recipes\b/i.test(statement.text)),
        ).not.toEqual([]);
    });

    it('anonymizes analytics events — ONE UPDATE nulling user_id AND query_text, never a DELETE (analytics U2)', async () => {
        // Origin KD4/AE4: erasure ANONYMIZES the events store. The rows and every folded count survive —
        // a DELETE here would erase history 015 is promised (SC2) and, worse, look correct in every test
        // that only checks "no user id remains". Stricter than ADR-0027 by RULING, not drift: the typed
        // query text is blanked alongside the id (the pair CHECK in 0043 makes the pairing structural).
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        const touching = control.statements().filter((statement) => /analytics_events/i.test(statement.text));

        expect(touching).toHaveLength(1);
        const sweep = touching[0];

        if (sweep === undefined) {
            throw new Error('unreachable: length asserted above');
        }

        expect(sweep.text).toMatch(/^update analytics_events/i);
        expect(sweep.text).toMatch(/set user_id = null, query_text = null/i);
        expect(sweep.text).toMatch(/where user_id = \$\d/i);
        expect(sweep.params).toContain(OWNER);
    });

    it('issues NO statement against recipe_impact_signals — counts never decrement on erasure (KD6)', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        for (const statement of control.statements()) {
            expect(statement.text).not.toMatch(/recipe_impact_signals/i);
        }
    });

    it('deletes the test-principal registry row and every test-reset job for the owner (ADR-0040)', async () => {
        // An erasure leaves no row naming the person. Both tables hold nothing but an opaque ULID and bookkeeping,
        // so they are DELETED rather than de-identified — a registry row with a NULL id means nothing.
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        const registry = control.statements().filter((s) => /test_principals/i.test(s.text));
        const jobs = control.statements().filter((s) => /test_reset_jobs/i.test(s.text));

        expect(registry).toHaveLength(1);
        expect(registry[0]?.text).toMatch(/^delete from test_principals where user_id = \$\d$/i);
        expect(registry[0]?.params).toEqual([OWNER]);
        // EVERY status, not only active ones: a completed reset job is still a row carrying the id.
        expect(jobs).toHaveLength(1);
        expect(jobs[0]?.text).toMatch(/^delete from test_reset_jobs where user_id = \$\d$/i);
        expect(jobs[0]?.params).toEqual([OWNER]);
        expect(control.txStatements().filter((s) => /test_principals|test_reset_jobs/i.test(s.text))).toHaveLength(2);
    });

    it('⛔ DELETES the erasing user’s import allowance ledger, in the erasure transaction, keyed on the owner (004 FR-022)', async () => {
        // The ledger holds an opaque ULID, a channel and a count — and it is the only thing in the database that
        // records WHEN a person last pasted. Nothing downstream needs it once the person is gone, so it is deleted,
        // not de-identified (`erasureSweepCoverage.test.ts` fails for any user-keyed table the sweep misses).
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        const ledger = control.statements().filter((s) => /import_allowance_events/i.test(s.text));

        expect(ledger).toHaveLength(1);
        expect(ledger[0]?.text).toMatch(/^delete from import_allowance_events where user_id = \$\d$/i);
        expect(ledger[0]?.params).toEqual([OWNER]);
        expect(control.txStatements().filter((s) => /import_allowance_events/i.test(s.text))).toHaveLength(1);
    });

    it('⛔ DELETES the erasing user’s bulk imports, in the erasure transaction, keyed on the owner (ADR-0072 §4)', async () => {
        // `recipe_imports.user_id` is the only user key of the three import tables. Its items and snapshot lines go with
        // it by cascade, and the recipes the import saved are swept as recipes; each ingredient's `import_line_id` is
        // SET NULL by the database. So ONE statement, and no hand-delete of items or lines.
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        const imports = control.statements().filter((s) => /recipe_import/i.test(s.text));

        expect(imports).toHaveLength(1);
        expect(imports[0]?.text).toMatch(/^delete from recipe_imports where user_id = \$\d$/i);
        expect(imports[0]?.params).toEqual([OWNER]);
        expect(control.txStatements().filter((s) => /recipe_import/i.test(s.text))).toHaveLength(1);
    });

    it('DELETES the erasing user’s public-version jobs, in the erasure transaction, keyed on the owner', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        const jobs = control.statements().filter((s) => /public_version_jobs/i.test(s.text));

        expect(jobs).toHaveLength(1);
        expect(jobs[0]?.text).toMatch(/^delete from public_version_jobs where user_id = \$\d$/i);
        expect(jobs[0]?.params).toEqual([OWNER]);
        expect(control.txStatements().filter((s) => /public_version_jobs/i.test(s.text))).toHaveLength(1);
    });

    it('does not hand-delete rows the FK cascade already removes', async () => {
        const control = createFakeDb();
        seedRemoved(control, REMOVED_A);

        await eraseRecipeRows(control.db, OWNER, []);

        const cascaded =
            /delete from (recipe_steps|ingredients|recipe_photos|recipe_versions|recipe_collections|recipe_version_pending_archives|recipe_import_items|recipe_import_lines)/i;

        for (const statement of control.statements()) {
            expect(statement.text).not.toMatch(cascaded);
        }
    });

    it('propagates a failure so the transaction rolls back and SQS retries', async () => {
        const control = createFakeDb();
        // 0 flip, 1 removed-SELECT — fail the flip so the whole tx rolls back.
        control.failExecuteAt(0, new Error('deadlock detected'));

        await expect(eraseRecipeRows(control.db, OWNER, [])).rejects.toThrow('deadlock detected');
    });
});

describe('erasure job lifecycle', () => {
    describe('claimErasureJob', () => {
        it('claims the single active job for the owner, counts the attempt', async () => {
            const control = createFakeDb();
            control.enqueue({ rows: [{ id: 'job-1' }] });

            const job = await claimErasureJob(control.db, OWNER);

            expect(job).toEqual({ id: 'job-1' });

            const [statement] = control.statements();
            expect(statement?.text).toMatch(/update account_erasure_jobs/i);
            expect(statement?.text).toMatch(/status = 'running'/i);
            // `attempts` must increment on the CLAIM, not on success: an attempt that dies mid-erasure
            // (the case worth counting) would never reach a success-path increment.
            expect(statement?.text).toMatch(/attempts = attempts \+ 1/i);
            // Claiming `queued` OR `running` is what makes an SQS redelivery resumable rather than a
            // no-op. The `idx_erasure_jobs_active_owner` unique partial index guarantees this predicate
            // matches at most ONE row, which is why the message needs no jobId.
            expect(statement?.text).toMatch(/where owner_id = \$\d and status in \('queued', 'running'\)/i);
            expect(statement.text).toMatch(/returning id$/i);
            expect(statement?.params).toEqual([OWNER]);
        });

        it('returns undefined when the owner has no active job (already-completed replay)', async () => {
            const control = createFakeDb();
            control.enqueue({ rows: [] });

            expect(await claimErasureJob(control.db, OWNER)).toBeUndefined();
        });
    });

    describe('markErasureJobCompleted', () => {
        it('completes only a job that is not failed and whose whole list was swept, and saves the swept list', async () => {
            const control = createFakeDb();
            control.enqueue({ rows: [{ id: 'job-1' }] });

            const removed = ['rec-1', 'rec-2'].map((recipeId) => ({ recipeId, mediaKey: null }));

            await markErasureJobCompleted(control.db, 'job-1', removed, OWNER);

            const [statement] = control.statements();
            expect(statement.text).toBe(
                "UPDATE account_erasure_jobs SET status = 'completed', removed_recipe_ids = $1::jsonb, removed_media_keys = $2::jsonb, last_error = NULL, updated_at = now() WHERE id = $3 AND status <> 'failed' AND COALESCE(removed_recipe_ids, '[]'::jsonb) <@ $4::jsonb RETURNING id",
            );
            const swept = JSON.stringify(['rec-1', 'rec-2']);
            const keys = JSON.stringify({ 'rec-1': null, 'rec-2': null });
            expect(statement.params).toEqual([swept, keys, 'job-1', swept]);
        });

        it('rejects by name when no row was completed', async () => {
            const control = createFakeDb();
            control.enqueue({ rows: [] });

            const outcome = await markErasureJobCompleted(control.db, 'job-1', [], OWNER).catch((e: unknown) => e);

            expect(isErasureJobNotActiveError(outcome)).toBe(true);
            expect(outcome).toMatchObject({ ownerId: OWNER, during: 'completion' });
        });
    });

    describe('recordErasureJobError', () => {
        it('records the error WITHOUT making the job status terminal', async () => {
            const control = createFakeDb();

            await recordErasureJobError(control.db, 'job-1', new Error('S3 unavailable'));

            const [statement] = control.statements();
            expect(statement?.text).toMatch(/update account_erasure_jobs set last_error = \$\d/i);
            expect(statement?.params[0]).toContain('S3 unavailable');
            expect(statement?.params[1]).toBe('job-1');
            // The crux. Writing `status = 'failed'` here would (a) drop the job out of the `queued`/
            // `running` set the T136b cron sweeper re-drains, stalling a legal request until the user
            // happens to ask again, and (b) let a re-POST create a second active job, so this message's
            // SQS retry would then violate `idx_erasure_jobs_active_owner` and crash (reproduced against
            // real Postgres). The job stays `running` because it IS still in flight — SQS will retry it.
            expect(statement?.text).not.toMatch(/status/i);
        });

        it('truncates a huge error so one poison failure cannot bloat the row', async () => {
            const control = createFakeDb();

            await recordErasureJobError(control.db, 'job-1', new Error('x'.repeat(5000)));

            const [statement] = control.statements();
            const lastErrorParam = statement?.params[0];
            expect(typeof lastErrorParam).toBe('string');
            expect((lastErrorParam as string).length).toBeLessThanOrEqual(1000);
        });

        it('records a non-Error throw without crashing the error path', async () => {
            const control = createFakeDb();

            await recordErasureJobError(control.db, 'job-1', 'a string was thrown');

            expect(control.statements()[0]?.params[0]).toContain('a string was thrown');
        });
    });
});

describe('sweepRecipeObjects (CR-002 / U3a — per-removed-recipe sweep)', () => {
    /** The removed recipe whose object subtree is swept — the per-recipe prefix `recipes/{owner}/{recipe}/`. */
    const REC = '00000000-0000-4000-8000-0000000000f1';
    const PFX = `recipes/01JOWNER/${REC}/`;

    /**
     * A `DeleteObjects` response with no per-key failures.
     *
     * Modelled explicitly because a real `DeleteObjects` ALWAYS resolves to a response object, and the
     * sweep now reads `Errors` off it. A mock that resolves `undefined` for the delete would be a fiction
     * that only the old, return-ignoring implementation could tolerate.
     */
    const deleteOk = (...keys: string[]): { Deleted: Array<{ Key: string }> } => ({
        Deleted: keys.map((Key) => ({ Key })),
    });

    /** Sweep the one prefix in one bucket, and give its result. */
    const sweep = async (send: unknown, bucket = 'media-bucket'): Promise<RecipeSweepResult> => {
        const prefix = { recipeId: REC, form: 'old', prefix: PFX } as const;
        const result = (await sweepRecipeObjects(asClient(send), [bucket], [prefix])).at(0);

        if (!result) {
            throw new Error('the sweep gave no result');
        }

        return result;
    };

    /** Throws the value as it is: a storage client that fails before it returns a promise. */
    const throwValue = (value: unknown): never => {
        throw value;
    };

    it('gives an Error that holds the value when the sweep threw something that is no Error', async () => {
        const send = vi.fn().mockImplementation(() => throwValue('a bare string'));

        const { error } = await sweep(send);

        expect(error).toBeInstanceOf(Error);
        expect(error?.cause).toBe('a bare string');
    });

    it('sweeps ONE recipe’s prefix (recipes/{owner}/{recipe}/), not the owner prefix, and returns the count', async () => {
        const send = vi
            .fn()
            .mockResolvedValueOnce({
                Contents: [{ Key: `${PFX}photos/a.jpg` }, { Key: `${PFX}versions/1.json` }],
                IsTruncated: false,
            })
            .mockResolvedValueOnce(deleteOk(`${PFX}photos/a.jpg`, `${PFX}versions/1.json`));

        const { deleted } = await sweep(send);

        expect(deleted).toBe(2);
        expect(send).toHaveBeenCalledTimes(2);
        expect(commandName(send.mock.calls[0][0])).toBe('ListObjectsV2');
        // THE scoping assertion: the prefix is the per-RECIPE prefix, so a KEPT recipe's media (under a
        // sibling `recipes/{owner}/{keptRecipe}/`) is never listed or deleted. Sweeping `recipes/{owner}/`
        // would delete it — the mutation this pins.
        expect(listInput(send.mock.calls[0][0])).toMatchObject({
            Bucket: 'media-bucket',
            Prefix: PFX,
            ContinuationToken: undefined,
        });
        expect(commandName(send.mock.calls[1][0])).toBe('DeleteObjects');
        expect(deleteKeys(send.mock.calls[1][0])).toEqual([`${PFX}photos/a.jpg`, `${PFX}versions/1.json`]);
    });

    it('returns 0 and issues no delete when the prefix is empty (Contents absent)', async () => {
        const send = vi.fn().mockResolvedValueOnce({ IsTruncated: false });

        const result = await sweep(send);

        expect(result).toEqual({ bucket: 'media-bucket', deleted: 0 });
        expect(send).toHaveBeenCalledTimes(1);
        expect(commandName(send.mock.calls[0][0])).toBe('ListObjectsV2');
    });

    it('reports an error when S3 reports per-key delete errors — a 200 with Errors is NOT success', async () => {
        const send = vi
            .fn()
            .mockResolvedValueOnce({
                Contents: [{ Key: `${PFX}photos/a.jpg` }, { Key: `${PFX}photos/locked.jpg` }],
                IsTruncated: false,
            })
            .mockResolvedValueOnce({
                Deleted: [{ Key: `${PFX}photos/a.jpg` }],
                Errors: [{ Key: `${PFX}photos/locked.jpg`, Code: 'AccessDenied', Message: 'Access Denied' }],
            });

        expect(String((await sweep(send)).error)).toContain('AccessDenied');
    });

    it('names the bucket and recipe, never a key or S3’s message, when a batch delete partially fails', async () => {
        const send = vi
            .fn()
            .mockResolvedValueOnce({ Contents: [{ Key: `${PFX}photos/locked.jpg` }], IsTruncated: false })
            .mockResolvedValueOnce({
                Errors: [{ Key: `${PFX}photos/locked.jpg`, Code: 'AccessDenied', Message: 'Access Denied' }],
            });

        const message = String((await sweep(send, 'archive-bucket')).error);

        expect(message).toContain('archive-bucket');
        expect(message).toContain(REC);
        expect(message).not.toContain('locked.jpg');
        expect(message).not.toContain('Access Denied');
    });

    it('says “no code” when S3 gives a per-key error without one', async () => {
        const send = vi
            .fn()
            .mockResolvedValueOnce({ Contents: [{ Key: `${PFX}photos/a.jpg` }], IsTruncated: false })
            .mockResolvedValueOnce({ Errors: [{ Key: `${PFX}photos/a.jpg` }] });

        expect(String((await sweep(send)).error)).toMatch(/first no code$/);
    });

    it('treats an empty Errors array as a clean success', async () => {
        const send = vi
            .fn()
            .mockResolvedValueOnce({ Contents: [{ Key: `${PFX}photos/a.jpg` }], IsTruncated: false })
            .mockResolvedValueOnce({ Deleted: [{ Key: `${PFX}photos/a.jpg` }], Errors: [] });

        await expect(sweep(send)).resolves.toEqual({ bucket: 'media-bucket', deleted: 1 });
    });

    it('skips keyless list entries and never sends an empty delete batch', async () => {
        const send = vi
            .fn()
            .mockResolvedValueOnce({
                Contents: [{ Key: undefined }, { Key: `${PFX}photos/only.jpg` }, {}],
                IsTruncated: false,
            })
            .mockResolvedValueOnce(deleteOk(`${PFX}photos/only.jpg`));

        const { deleted } = await sweep(send);

        expect(deleted).toBe(1);
        expect(deleteKeys(send.mock.calls[1][0])).toEqual([`${PFX}photos/only.jpg`]);
    });

    it('does not issue a delete for a page whose entries are all keyless', async () => {
        const send = vi.fn().mockResolvedValueOnce({ Contents: [{ Key: undefined }, {}], IsTruncated: false });

        const result = await sweep(send);

        expect(result).toEqual({ bucket: 'media-bucket', deleted: 0 });
        expect(send).toHaveBeenCalledTimes(1);
        expect(commandName(send.mock.calls[0][0])).toBe('ListObjectsV2');
    });

    it('follows the continuation token across pages and aggregates the total deleted', async () => {
        const pages = [
            {
                Contents: [{ Key: `${PFX}photos/p1a` }, { Key: `${PFX}photos/p1b` }],
                IsTruncated: true,
                NextContinuationToken: 'token-2',
            },
            { Contents: [{ Key: `${PFX}photos/p2a` }], IsTruncated: false },
        ];
        let listCall = 0;
        const send = vi.fn((cmd: { command: string }) =>
            Promise.resolve(cmd.command === 'ListObjectsV2' ? pages[listCall++] : {}),
        );

        const { deleted } = await sweep(send);

        expect(deleted).toBe(3);
        expect(send).toHaveBeenCalledTimes(4);
        expect(listInput(send.mock.calls[0][0]).ContinuationToken).toBeUndefined();
        expect(listInput(send.mock.calls[2][0]).ContinuationToken).toBe('token-2');
        expect(deleteKeys(send.mock.calls[3][0])).toEqual([`${PFX}photos/p2a`]);
    });

    it('stops (no infinite loop) when a page is truncated but yields no next token', async () => {
        const send = vi
            .fn()
            .mockResolvedValueOnce({
                Contents: [{ Key: `${PFX}photos/a` }],
                IsTruncated: true,
                NextContinuationToken: undefined,
            })
            .mockResolvedValueOnce(deleteOk(`${PFX}photos/a`));

        const { deleted } = await sweep(send);

        expect(deleted).toBe(1);
        expect(send).toHaveBeenCalledTimes(2);
    });

    /** A refused S3 call, as the SDK raises it: the code is the error's name, and the message names the object. */
    const refused = (message: string): Error => Object.assign(new Error(message), { name: 'AccessDenied' });

    it('returns a refused LIST for the caller to act on, with S3’s code and without the prefix or a cause', async () => {
        const send = vi.fn().mockRejectedValueOnce(refused(`denied on ${PFX}`));

        const { deleted, error } = await sweep(send);

        expect(deleted).toBe(0);
        expect(String(error)).toContain('S3 failed to delete');
        expect(String(error)).toContain('media-bucket: AccessDenied');
        expect(error).toHaveProperty('name', 'AccessDenied');
        expect(String(error)).not.toContain(PFX);
        expect(error).not.toHaveProperty('cause');
    });

    it('returns a refused DELETE with S3’s code and without the prefix', async () => {
        const send = vi
            .fn()
            .mockResolvedValueOnce({ Contents: [{ Key: `${PFX}photos/a.jpg` }], IsTruncated: false })
            .mockRejectedValueOnce(refused(`denied on ${PFX}photos/a.jpg`));

        const message = String((await sweep(send)).error);

        expect(message).toContain('S3 failed to delete');
        expect(message).toContain('media-bucket: AccessDenied');
        expect(message).not.toContain(PFX);
    });

    // A3: the sweep of one recipe runs its forms and buckets at the same time.
    it('starts all four sweeps before the first ends, and one failing leaves the other three to delete', async () => {
        const keyed = `recipes/${OWNER_MEDIA_KEY}/${RECIPE_MEDIA_KEY}/`;
        const release: Array<() => void> = [];
        const send = vi.fn((command: unknown) => {
            if (commandName(command) !== 'ListObjectsV2') {
                return Promise.resolve({});
            }

            const { Bucket, Prefix = '' } = listInput(command);

            return new Promise((resolve, reject) => {
                release.push(() => {
                    if (Bucket === 'media-bucket' && Prefix === keyed) {
                        reject(refused('denied'));
                    } else {
                        resolve({ Contents: [{ Key: `${Prefix}a.jpg` }], IsTruncated: false });
                    }
                });
            });
        });

        const running = sweepRecipeObjects(
            asClient(send),
            ['media-bucket', 'archive-bucket'],
            [
                { recipeId: REC, form: 'old', prefix: PFX },
                { recipeId: REC, form: 'new', prefix: keyed },
            ],
        );

        expect(release).toHaveLength(4);
        release.forEach((end) => {
            end();
        });

        const results = await running;

        expect(results.map(({ bucket, deleted }) => `${bucket} ${String(deleted)}`)).toEqual([
            'media-bucket 1',
            'archive-bucket 1',
            'media-bucket 0',
            'archive-bucket 1',
        ]);
        expect(results.filter((result) => result.error !== undefined)).toHaveLength(1);
    });
});

describe('handler', () => {
    let control: FakeDbControl;

    let erase = { count: 0, deleteAt: 0 };

    // A removed recipe the default happy-path seeds, so there is exactly one recipe to sweep per bucket.
    const REMOVED_1 = '00000000-0000-4000-8000-0000000000e1';
    const REMOVED_2 = '00000000-0000-4000-8000-0000000000e2';
    const DONATE = '00000000-0000-4000-8000-00000000cd09';

    /** The claim row (RETURNING id). `publishRecipeIds` is read only by {@link seedRecord}, for the choice row. */
    const claimRow = (
        overrides: Partial<{ id: string; publishRecipeIds: string[] | null }> = {},
    ): { rows: unknown[] } => ({
        rows: [{ id: 'job-1', publishRecipeIds: null, ...overrides }],
    });

    /**
     * Seed one record's happy path onto the shared FIFO results queue: claim, the two locks, the choice (the claim row's
     * `publishRecipeIds`, which only this seeding reads), every statement of `eraseRecipeRows` (only its DELETE returns
     * rows), the list read, then the completion.
     *
     * @param db - The fake db to seed.
     * @param claim - The claim row this record's `claimErasureJob` reads back.
     * @param removedIds - The recipe ids this record's DELETE returns.
     * @param listedIds - The ids every saved list of this cook holds when the run reads them.
     * @sideEffect Enqueues results onto the fake db's shared queue.
     */
    const seedRecord = (
        db: FakeDbControl,
        claim: { rows: unknown[] },
        removedIds: string[],
        listedIds: string[] = removedIds,
    ): void => {
        const [claimed] = claim.rows as Array<{ publishRecipeIds?: string[] }>;

        db.enqueue(claim);
        db.enqueue({ rows: [] }); // handle lock
        db.enqueue({ rows: [{ id: 'job-1' }] }); // job lock
        db.enqueue({ rows: [{ publishRecipeIds: claimed.publishRecipeIds ?? [] }] }); // the choice

        for (let i = 0; i < erase.count; i += 1) {
            db.enqueue({ rows: i === erase.deleteAt ? removedIds.map(deletedRow) : [] });
        }

        // A job with no media keys recorded, so these sweeps are of the owner-id form only.
        db.enqueue({ rows: [{ removed_recipe_ids: listedIds, removed_media_keys: null, owner_media_key: null }] });
        db.enqueue({ rows: [{ id: 'job-1' }] });
    };

    beforeAll(async () => {
        erase = await measureErase();
    });

    beforeEach(() => {
        process.env['RECIPE_MEDIA_BUCKET'] = 'media-bucket';
        process.env['RECIPE_ARCHIVE_BUCKET'] = 'archive-bucket';
        // An undeployed stage: a missing distribution id is a logged no-op here, and a REFUSAL on any other (below).
        process.env['STAGE'] = 'test';
        delete process.env['MEDIA_DISTRIBUTION_ID'];
        control = createFakeDb();
        vi.mocked(getRecipeDbMock).mockReturnValue(control.db as never);
        // Default happy path: one active job, one removed recipe to sweep.
        seedRecord(control, claimRow(), [REMOVED_1]);
        s3Send.mockImplementation(() => {
            timeline.push('s3');

            return Promise.resolve({ IsTruncated: false });
        });
        cdnInvalidate.mockImplementation(() => {
            timeline.push('cdn');

            return Promise.resolve(undefined);
        });
    });

    afterEach(() => {
        delete process.env['RECIPE_MEDIA_BUCKET'];
        delete process.env['RECIPE_ARCHIVE_BUCKET'];
        delete process.env['STAGE'];
        delete process.env['MEDIA_DISTRIBUTION_ID'];
    });

    it('sweeps EACH removed recipe’s prefix in BOTH the media and the version-archive bucket', async () => {
        await runHandler(makeErasureEvent({ ownerId: OWNER }));

        const listed = s3Send.mock.calls
            .map((call) => listInput(call[0]))
            .filter((input) => input.Prefix !== undefined);

        // verticals-8: version archives live under the SAME per-recipe prefix in a DIFFERENT bucket, so
        // this sweep reaches them. Per REMOVED recipe, never the owner prefix — a KEPT public recipe's
        // photos + version snapshots (under a sibling recipe prefix) must survive.
        expect(listed.map((input) => input.Bucket)).toEqual(['media-bucket', 'archive-bucket']);

        for (const input of listed) {
            expect(input.Prefix).toBe(`recipes/${OWNER}/${REMOVED_1}/`);
        }
    });

    it('flips DONATED recipes using the choice found in the job rows, not the message', async () => {
        // The message carries an EMPTY election, but the claimed ROW carries [DONATE]. The flip must use the
        // ROW — so a stale/forged/empty message can neither delete a donated recipe nor donate one the owner
        // did not elect. Mutation: reading the election from the message would flip nothing here.
        const rowControl = createFakeDb();
        seedRecord(rowControl, claimRow({ publishRecipeIds: [DONATE] }), [REMOVED_1]);
        vi.mocked(getRecipeDbMock).mockReturnValue(rowControl.db as never);

        await runHandler(makeErasureEvent({ ownerId: OWNER, publishRecipeIds: [] }));

        const flip = rowControl.statements().find((s) => /update recipes set visibility/i.test(s.text));
        expect(flip?.params).toEqual([JSON.stringify([DONATE]), OWNER, JSON.stringify(PRIVATE_ONLY_SOURCE_KEYS)]);
    });

    describe('two removed recipes', () => {
        beforeEach(() => {
            const two = createFakeDb();
            seedRecord(two, claimRow(), [REMOVED_1, REMOVED_2]);
            control = two;
            vi.mocked(getRecipeDbMock).mockReturnValue(two.db);
        });

        it('logs the number of objects deleted from each bucket, over all the recipes', async () => {
            const logged = vi.spyOn(logger, 'info');
            s3Send.mockImplementation((command: unknown) => {
                if (commandName(command) !== 'ListObjectsV2') {
                    return Promise.resolve({});
                }

                const { Bucket, Prefix } = listInput(command);
                const names = Bucket === 'media-bucket' ? ['a', 'b'] : ['c'];

                return Promise.resolve({
                    IsTruncated: false,
                    Contents: names.map((name) => ({ Key: `${Prefix ?? ''}${name}` })),
                });
            });

            await runHandler(makeErasureEvent({ ownerId: OWNER }));

            expect(logged).toHaveBeenCalledWith(
                'recipe account data erased',
                expect.objectContaining({ deletedMedia: 4, deletedArchives: 2 }),
            );
            logged.mockRestore();
        });

        it('stops at the first failed recipe: the next one is not listed and the job is not completed', async () => {
            s3Send.mockReset();
            s3Send.mockRejectedValue(new Error('S3 down'));

            await expect(runHandler(makeErasureEvent({ ownerId: OWNER }))).rejects.toThrow(/S3 failed to delete/);

            expect(s3Send.mock.calls.map((call) => listInput(call[0]).Prefix)).toEqual([
                `recipes/${OWNER}/${REMOVED_1}/`,
                `recipes/${OWNER}/${REMOVED_1}/`,
            ]);
            expect(control.statements().some((s) => /status = 'completed'/i.test(s.text))).toBe(false);
        });
    });

    describe('CDN invalidation (HAZ-051/067/039)', () => {
        it('invalidates the owner’s wildcard media-prefix path LAST — strictly after BOTH S3 sweeps', async () => {
            await runHandler(makeErasureEvent({ ownerId: OWNER }));

            expect(cdnInvalidate).toHaveBeenCalledTimes(1);
            // ONE owner-prefix wildcard path (not one per removed recipe): it costs the same single path
            // regardless of how many recipes were removed, and harmlessly over-purges a kept recipe's edge
            // cache (which re-caches from origin). The archive bucket is never invalidated.
            expect(cdnInvalidate).toHaveBeenCalledWith([`/recipes/${OWNER}/*`]);

            const sweeps = timeline.filter((entry) => entry === 's3');
            const cdnIndex = timeline.indexOf('cdn');
            const lastSweepIndex = timeline.lastIndexOf('s3');

            // Both real-data sweeps — media AND archive (for the one removed recipe) — ran.
            expect(sweeps).toHaveLength(2);
            expect(cdnIndex).toBeGreaterThanOrEqual(0);
            // Finding 1 (HAZ-051/067): the CDN purge is a best-effort edge-cache hygiene step and must
            // NEVER gate real data deletion, so it is ordered strictly after ALL S3 sweeps.
            expect(cdnIndex).toBeGreaterThan(lastSweepIndex);
        });

        it('builds the CDN port from MEDIA_DISTRIBUTION_ID (the config the adapter itself gates on)', async () => {
            process.env['MEDIA_DISTRIBUTION_ID'] = 'E1234567890';

            await runHandler(makeErasureEvent({ ownerId: OWNER }));

            expect(createCloudFrontInvalidationMock).toHaveBeenCalledWith(
                expect.objectContaining({ distributionId: 'E1234567890' }),
            );
        });

        it('a CDN invalidation failure does NOT prevent the archive sweep — real data deletion is never gated on the CDN purge (Finding 1)', async () => {
            cdnInvalidate.mockRejectedValueOnce(new Error('CloudFront throttled'));

            await expect(runHandler(makeErasureEvent({ ownerId: OWNER }))).rejects.toThrow('CloudFront throttled');

            const annotation = control.statements().find((s) => /last_error/i.test(s.text));
            expect(annotation?.params[0]).toContain('CloudFront throttled');
            expect(control.statements().some((s) => /status = 'completed'/i.test(s.text))).toBe(false);
            // Both S3 sweeps already ran by the time the CDN call (issued LAST) can fail — so a CDN
            // misconfiguration never orphans the archive bucket's PII.
            expect(timeline.filter((entry) => entry === 's3')).toHaveLength(2);
            expect(cdnInvalidate).toHaveBeenCalledTimes(1);
        });

        it('is never invoked when the interlock refuses to erase (no job row for the owner)', async () => {
            const misrouted = createFakeDb();
            misrouted.enqueue({ rows: [] });
            misrouted.enqueue({ rows: [] });
            vi.mocked(getRecipeDbMock).mockReturnValue(misrouted.db as never);

            // The refusal FAILS the delivery (see the interlock test below); the point here is that nothing
            // CDN-shaped ran on the way out.
            await expect(runHandler(makeErasureEvent({ ownerId: OWNER }))).rejects.toThrow();

            expect(cdnInvalidate).not.toHaveBeenCalled();
        });

        // ADR-0064: a deployed invocation with no distribution id would erase the S3 objects and leave the photos
        // served from the edge. It must fail BEFORE any destructive work, so SQS redelivers and the alarm fires.
        it.each(['prod', 'sandbox', 'pr-91'])(
            '⛔ REFUSES on deployed stage %s without MEDIA_DISTRIBUTION_ID: nothing erased, nothing swept',
            async (stage) => {
                process.env['STAGE'] = stage;

                await expect(runHandler(makeErasureEvent({ ownerId: OWNER }))).rejects.toThrow(/MEDIA_DISTRIBUTION_ID/);

                expect(timeline).toEqual([]);
                expect(control.statements()).toEqual([]);
                expect(cdnInvalidate).not.toHaveBeenCalled();
            },
        );

        it('is never invoked when RECIPE_MEDIA_BUCKET is unset (fails fast before any destructive work)', async () => {
            delete process.env['RECIPE_MEDIA_BUCKET'];

            await expect(runHandler(makeErasureEvent({ ownerId: OWNER }))).rejects.toThrow(/RECIPE_MEDIA_BUCKET/);
            expect(cdnInvalidate).not.toHaveBeenCalled();
        });
    });

    it('erases the database rows BEFORE sweeping S3', async () => {
        await runHandler(makeErasureEvent({ ownerId: OWNER }));

        const firstSweep = timelineIndex(/^s3$/);
        const deleteRecipes = timelineIndex(/^db:delete from recipes/i);
        const deleteCollections = timelineIndex(/^db:delete from collections/i);

        expect(firstSweep).toBeGreaterThanOrEqual(0);
        expect(deleteRecipes).toBeGreaterThanOrEqual(0);
        expect(deleteCollections).toBeGreaterThanOrEqual(0);
        // Rows first, then objects: the reachable DB copy of the personal data goes first, and the removed
        // id set is captured on the row inside the delete transaction, so a crash before the sweep still
        // converges (the redelivery reads the captured ids back). The reverse order would leave live rows
        // pointing at objects that no longer exist.
        expect(deleteRecipes).toBeLessThan(firstSweep);
        expect(deleteCollections).toBeLessThan(firstSweep);
    });

    it('marks the job completed only AFTER both buckets are swept', async () => {
        await runHandler(makeErasureEvent({ ownerId: OWNER }));

        const completed = timelineIndex(/^db:update account_erasure_jobs set status = 'completed'/i);
        const sweeps = timeline.filter((entry) => entry === 's3');

        expect(completed).toBeGreaterThanOrEqual(0);
        const swept = JSON.stringify([REMOVED_1]);
        expect(control.statements().find((s) => /status = 'completed'/i.test(s.text))?.params).toEqual([
            swept,
            JSON.stringify({ [REMOVED_1]: null }),
            'job-1',
            swept,
        ]);
        expect(sweeps).toHaveLength(2);
        expect(timeline.lastIndexOf('s3')).toBeLessThan(completed);
        expect(timeline.lastIndexOf('cdn')).toBeLessThan(completed);
    });

    it('claims the job before doing any destructive work', async () => {
        await runHandler(makeErasureEvent({ ownerId: OWNER }));

        const statements = control.statements();

        expect(statements[0]?.text).toMatch(/update account_erasure_jobs/i);
        expect(statements[0]?.text).toMatch(/status = 'running'/i);
    });

    it('converges on a crash replay: sweeps the SAVED list even after the rows are gone (U3a)', async () => {
        // A redelivery of a still-`running` job AFTER the erase transaction committed: the DELETE returns nothing, and the
        // saved list still names the recipe. Without reading it, the objects would be orphaned for ever.
        const replay = createFakeDb();
        seedRecord(replay, claimRow(), [], [REMOVED_1]);
        vi.mocked(getRecipeDbMock).mockReturnValue(replay.db as never);

        await runHandler(makeErasureEvent({ ownerId: OWNER }));

        const prefixes = s3Send.mock.calls.map((call) => listInput(call[0]).Prefix);
        expect(prefixes).toEqual([`recipes/${OWNER}/${REMOVED_1}/`, `recipes/${OWNER}/${REMOVED_1}/`]);
    });

    it('sweeps exactly the ids of every saved list of this cook, read after the row transaction', async () => {
        const all = createFakeDb();
        seedRecord(all, claimRow(), [REMOVED_1], [REMOVED_1, REMOVED_2]);
        vi.mocked(getRecipeDbMock).mockReturnValue(all.db);

        await runHandler(makeErasureEvent({ ownerId: OWNER }));

        const read = all.statements().find((s) => /^select job\.removed/i.test(s.text));
        expect(read?.text).toBe(READ_RECORDS_TEXT);
        expect(read?.params).toEqual([OWNER]);
        expect(all.txStatements().some((s) => /^select job\.removed/i.test(s.text))).toBe(false);
        expect(timelineIndex(/^db:select job\.removed/i)).toBeGreaterThan(timelineIndex(/^db:delete from recipes/i));
        const prefixes = s3Send.mock.calls.map((call) => listInput(call[0]).Prefix);
        expect(prefixes).toEqual([
            `recipes/${OWNER}/${REMOVED_1}/`,
            `recipes/${OWNER}/${REMOVED_1}/`,
            `recipes/${OWNER}/${REMOVED_2}/`,
            `recipes/${OWNER}/${REMOVED_2}/`,
        ]);
    });

    /** Seed a run whose one removed recipe has a media key, so it is swept in both forms. */
    const seedKeyed = (record: Record<string, unknown> = {}): FakeDbControl => {
        const keyed = createFakeDb();
        keyed.enqueue(claimRow());
        keyed.enqueue({ rows: [] }); // handle lock
        keyed.enqueue({ rows: [{ id: 'job-1' }] }); // job lock
        keyed.enqueue({ rows: [{ publishRecipeIds: [] }] }); // the choice

        for (let i = 0; i < erase.count; i += 1) {
            keyed.enqueue({ rows: i === erase.deleteAt ? [deletedRow(REMOVED_1)] : [] });
        }

        keyed.enqueue({
            rows: [
                {
                    removed_recipe_ids: [REMOVED_1],
                    removed_media_keys: { [REMOVED_1]: RECIPE_MEDIA_KEY },
                    owner_media_key: OWNER_MEDIA_KEY,
                    ...record,
                },
            ],
        });
        keyed.enqueue({ rows: [{ id: 'job-1' }] });
        vi.mocked(getRecipeDbMock).mockReturnValue(keyed.db);

        return keyed;
    };

    it('touches no object and does not complete when a removed id has no media key entry', async () => {
        const good = '00000000-0000-4000-8000-0000000000e1';
        const bad = '00000000-0000-4000-8000-0000000000e2';
        const keyed = seedKeyed({ removed_recipe_ids: [good, bad], removed_media_keys: { [good]: RECIPE_MEDIA_KEY } });

        await expect(runHandler(makeErasureEvent({ ownerId: OWNER }))).rejects.toThrow(bad);

        expect(s3Send).not.toHaveBeenCalled();
        expect(cdnInvalidate).not.toHaveBeenCalled();
        expect(keyed.statements().some((s) => /status = 'completed'/i.test(s.text))).toBe(false);
        expect(keyed.statements().find((s) => /set last_error/i.test(s.text))?.params[0]).toContain(bad);
    });

    it('keeps a failed statement’s params, which hold media keys, out of last_error and the thrown error', async () => {
        const keyed = seedKeyed();
        const cause = Object.assign(new Error(`rejected ${RECIPE_MEDIA_KEY}`), { code: '40001' });
        // The completion: after the claim, two locks, the choice, the row step and the records read.
        keyed.failExecuteAt(
            erase.count + 5,
            new DrizzleQueryError('UPDATE account_erasure_jobs SET status', [RECIPE_MEDIA_KEY], cause),
        );

        const thrown: unknown = await runHandler(makeErasureEvent({ ownerId: OWNER })).catch((error: unknown) => error);

        const expected = 'Failed query (SQLSTATE 40001): UPDATE account_erasure_jobs SET status';
        expect(thrown).toEqual(new Error(expected));
        expect(thrown).not.toHaveProperty('cause');
        expect(keyed.statements().find((s) => /set last_error/i.test(s.text))?.params[0]).toBe(expected);
    });

    it('sweeps a keyed recipe in both forms and both buckets, then purges both CDN paths', async () => {
        seedKeyed();

        await runHandler(makeErasureEvent({ ownerId: OWNER }));

        const swept = s3Send.mock.calls.map((call) => {
            const { Bucket, Prefix } = listInput(call[0]);

            return `${Bucket ?? ''} ${Prefix ?? ''}`;
        });
        const keyedPrefix = `recipes/${OWNER_MEDIA_KEY}/${RECIPE_MEDIA_KEY}/`;
        expect([...swept].sort((a, b) => a.localeCompare(b))).toEqual(
            [
                `archive-bucket recipes/${OWNER}/${REMOVED_1}/`,
                `archive-bucket ${keyedPrefix}`,
                `media-bucket recipes/${OWNER}/${REMOVED_1}/`,
                `media-bucket ${keyedPrefix}`,
            ].sort((a, b) => a.localeCompare(b)),
        );
        expect(cdnInvalidate).toHaveBeenCalledWith([`/recipes/${OWNER}/*`, `/recipes/${OWNER_MEDIA_KEY}/*`]);
    });

    it('does not complete the job when one new-form sweep of the four fails, and still runs the other three', async () => {
        const keyed = seedKeyed();
        s3Send.mockImplementation((command: unknown) => {
            const { Bucket, Prefix } = listInput(command);

            return Bucket === 'media-bucket' && Prefix?.includes(RECIPE_MEDIA_KEY)
                ? Promise.reject(new Error(`denied on ${Prefix}`))
                : Promise.resolve({ IsTruncated: false });
        });

        const outcome = await runHandler(makeErasureEvent({ ownerId: OWNER })).catch((e: unknown) => e);

        expect(String(outcome)).toContain('(new form) from media-bucket');
        expect(String(outcome)).not.toContain(RECIPE_MEDIA_KEY);
        expect(outcome).not.toHaveProperty('cause');
        expect(s3Send).toHaveBeenCalledTimes(4);
        expect(keyed.statements().some((s) => /status = 'completed'/i.test(s.text))).toBe(false);
    });

    it('does not write last_error on a job that is no longer this run’s', async () => {
        const gone = createFakeDb();
        gone.enqueue(claimRow());
        vi.mocked(getRecipeDbMock).mockReturnValue(gone.db);

        const outcome = await runHandler(makeErasureEvent({ ownerId: OWNER })).catch((e: unknown) => e);

        expect(isErasureJobNotActiveError(outcome)).toBe(true);
        expect(outcome).toMatchObject({ during: 'rowStep' });
        expect(gone.statements().some((s) => /set last_error/i.test(s.text))).toBe(false);
    });

    it('counts a message after `completed` as done, without a row step, a sweep or a CDN call', async () => {
        const replayControl = createFakeDb();
        replayControl.enqueue({ rows: [] }); // claim: no active job
        replayControl.enqueue({ rows: [{ exists: 1 }] }); // a completed job exists
        vi.mocked(getRecipeDbMock).mockReturnValue(replayControl.db as never);

        await expect(runHandler(makeErasureEvent({ ownerId: OWNER }))).resolves.toBeUndefined();

        // The claim and the completed check: nothing else, so no completion is sent either.
        expect(replayControl.statements()).toHaveLength(2);
        expect(replayControl.statements()[1]?.text).toBe(
            "SELECT 1 FROM account_erasure_jobs WHERE owner_id = $1 AND status = 'completed' LIMIT 1",
        );
        expect(replayControl.transactionCount()).toBe(0);
        expect(s3Send).not.toHaveBeenCalled();
        expect(cdnInvalidate).not.toHaveBeenCalled();
    });

    it('fails a message whose cook has only failed jobs, without a row step', async () => {
        const failed = createFakeDb();
        failed.enqueue({ rows: [] }); // claim: no active job
        failed.enqueue({ rows: [] }); // no completed job
        failed.enqueue({ rows: [{ exists: 1 }] }); // but a job exists
        vi.mocked(getRecipeDbMock).mockReturnValue(failed.db);

        const outcome = await runHandler(makeErasureEvent({ ownerId: OWNER })).catch((e: unknown) => e);

        expect(isErasureJobNotActiveError(outcome)).toBe(true);
        expect(outcome).toMatchObject({ during: 'claim' });
        expect(failed.transactionCount()).toBe(0);
        expect(s3Send).not.toHaveBeenCalled();
    });

    it('refuses to erase, issues NO destructive work, and FAILS the delivery when no job row exists for the owner in THIS DB', async () => {
        // The interlock: a claim returns nothing AND no row of any status exists for the owner in this
        // database. That is a MISROUTED message, not a replay. The worker must refuse: no DELETE, no S3 sweep.
        //
        // ⛔ AND IT MUST NOT ACKNOWLEDGE. This suite used to assert `resolves.toBeUndefined()` here, per the
        // 2026-07-18 hardening plan's "the message still acks (it is genuinely not this DB's job)". That made
        // a misrouted LEGAL erasure request a false success — the one failure this worker's docstring says it
        // is designed against: SQS never redelivers, nothing reaches the DLQ, `AccountErasureDlqAlarm` never
        // pages, and the real request is lost without a signal. Failing the delivery costs a handful of
        // read-only retries (the interlock refuses each one) and ends in the DLQ, where a human sees it.
        const misrouted = createFakeDb();
        misrouted.enqueue({ rows: [] }); // claim: no active row
        misrouted.enqueue({ rows: [] }); // interlock: NO row of any status for this owner in this DB
        vi.mocked(getRecipeDbMock).mockReturnValue(misrouted.db as never);

        const outcome = await runHandler(makeErasureEvent({ ownerId: OWNER })).catch((error: unknown) => error);

        expect(isMisroutedErasureMessageError(outcome)).toBe(true);
        expect(s3Send).not.toHaveBeenCalled();
        expect(misrouted.statements().some((s) => /delete from recipes/i.test(s.text))).toBe(false);
        expect(misrouted.statements().some((s) => /delete from collections/i.test(s.text))).toBe(false);
        // No job row means no `last_error` annotation either — there is no row to annotate.
        expect(misrouted.statements().some((s) => /last_error/i.test(s.text))).toBe(false);
    });

    it('records last_error and rethrows when the S3 sweep fails, leaving the job non-terminal', async () => {
        s3Send.mockReset();
        s3Send.mockRejectedValue(new Error('S3 down'));

        await expect(runHandler(makeErasureEvent({ ownerId: OWNER }))).rejects.toThrow(/S3 failed to delete/);

        const annotation = control.statements().find((s) => /last_error/i.test(s.text));
        expect(annotation?.params[0]).toContain('S3 failed to delete');
        expect(annotation?.params[0]).not.toContain('recipes/');
        expect(annotation?.params[1]).toBe('job-1');
        expect(control.statements().some((s) => /status = 'completed'/i.test(s.text))).toBe(false);
    });

    it('surfaces the ORIGINAL failure even when recording last_error also fails', async () => {
        const failing = createFakeDb();
        failing.enqueue(claimRow()); // 0 = claim
        // 1 = the handle lock fails → the row transaction rolls back; 2 = the last_error annotation.
        failing.failExecuteAt(1, new Error('deadlock detected'));
        failing.failExecuteAt(2, new Error('connection terminated'));
        vi.mocked(getRecipeDbMock).mockReturnValue(failing.db as never);

        // The annotation is best-effort telemetry; masking the real cause with the telemetry's own
        // failure would send an on-call engineer chasing the wrong error.
        await expect(runHandler(makeErasureEvent({ ownerId: OWNER }))).rejects.toThrow('deadlock detected');
    });

    it('fails fast when RECIPE_MEDIA_BUCKET is unset — before touching the DB or S3', async () => {
        delete process.env['RECIPE_MEDIA_BUCKET'];

        await expect(runHandler(makeErasureEvent({ ownerId: OWNER }))).rejects.toThrow(/RECIPE_MEDIA_BUCKET/);
        expect(getRecipeDbMock).not.toHaveBeenCalled();
        expect(s3Send).not.toHaveBeenCalled();
    });

    it('fails fast when RECIPE_ARCHIVE_BUCKET is unset — before touching the DB or S3', async () => {
        delete process.env['RECIPE_ARCHIVE_BUCKET'];

        await expect(runHandler(makeErasureEvent({ ownerId: OWNER }))).rejects.toThrow(/RECIPE_ARCHIVE_BUCKET/);
        expect(getRecipeDbMock).not.toHaveBeenCalled();
        expect(s3Send).not.toHaveBeenCalled();
    });

    it('propagates a poison-message parse failure instead of silently acking it', async () => {
        const event: SQSEvent = { Records: [makeSqsRecord('{not json')] };

        await expect(runHandler(event)).rejects.toThrow(SyntaxError);
    });

    it('rejects a blank-owner message before any destructive work', async () => {
        const event: SQSEvent = { Records: [makeSqsRecord(JSON.stringify({ ownerId: '', requestedAt: 'x' }))] };

        await expect(runHandler(event)).rejects.toThrow(/ownerId/);
        expect(s3Send).not.toHaveBeenCalled();
    });

    it('stops on the first record whose erase fails so SQS can retry the batch', async () => {
        s3Send.mockReset();
        s3Send.mockRejectedValue(new Error('S3 down'));

        await expect(runHandler(makeErasureEvent({ ownerId: OWNER }, { ownerId: OWNER_2 }))).rejects.toThrow(
            /S3 failed to delete/,
        );
        // Second record must not have been processed after the first threw.
        expect(getRecipeDbMock).toHaveBeenCalledTimes(1);
    });

    it('processes every record in a multi-record batch, sweeping each owner’s removed recipe', async () => {
        const multi = createFakeDb();
        // The FakeDb serves ONE global results queue, so seed both records in order. Each record consumes:
        // claim + eraseRecipeRows' 10 statements + mark-completed = 12 executes; the removed-SELECT (execute
        // 2 within the record) must return that record's removed recipe.
        seedRecord(multi, claimRow({ id: 'job-1' }), [REMOVED_1]); // record 1 (12 executes)
        seedRecord(multi, claimRow({ id: 'job-2' }), [REMOVED_2]); // record 2 (12 executes)
        vi.mocked(getRecipeDbMock).mockReturnValue(multi.db as never);

        await runHandler(makeErasureEvent({ ownerId: OWNER }, { ownerId: OWNER_2 }));

        const prefixes = s3Send.mock.calls.map((call) => listInput(call[0]).Prefix);
        expect(prefixes).toEqual([
            `recipes/${OWNER}/${REMOVED_1}/`,
            `recipes/${OWNER}/${REMOVED_1}/`,
            `recipes/${OWNER_2}/${REMOVED_2}/`,
            `recipes/${OWNER_2}/${REMOVED_2}/`,
        ]);
    });
});

describe('eraseRowsForJob — the row step belongs to an active job, and the choice is the cook’s last one', () => {
    const CHOSEN = '00000000-0000-4000-8000-00000000cd07';
    const HANDLE_LOCK = 'SELECT 1 FROM author_handles WHERE user_id = $1 FOR UPDATE';
    const JOB_LOCK =
        "SELECT id FROM account_erasure_jobs WHERE id = $1 AND owner_id = $2 AND status IN ('queued', 'running') FOR UPDATE";
    const CHOICE =
        "UPDATE account_erasure_jobs AS job SET publish_recipe_ids = COALESCE(( SELECT CASE WHEN EXISTS ( SELECT 1 FROM account_erasure_jobs AS used WHERE used.owner_id = job.owner_id AND used.id <> job.id AND used.removed_recipe_ids IS NOT NULL AND used.created_at >= asked.created_at ) THEN '[]'::jsonb ELSE asked.publish_recipe_ids END FROM account_erasure_jobs AS asked WHERE asked.owner_id = job.owner_id AND asked.trigger_source = 'user' ORDER BY asked.created_at DESC, asked.id DESC LIMIT 1), '[]'::jsonb), updated_at = now() WHERE job.id = $1 AND job.owner_id = $2 RETURNING job.publish_recipe_ids AS \"publishRecipeIds\"";

    const seed = (control: FakeDbControl, lock: unknown[], choice: unknown[]): void => {
        control.enqueue({ rows: [] }, { rows: lock }, { rows: choice });
    };

    it('locks the handle, then this job, then writes the choice on it, then runs the row step, in one transaction', async () => {
        const control = createFakeDb();
        seed(control, [{ id: 'job-1' }], [{ publishRecipeIds: [CHOSEN] }]);

        await eraseRowsForJob(control.db, OWNER, 'job-1');

        const [handle, lock, choice, ...rowStep] = control.statements();
        expect(handle).toEqual({ text: HANDLE_LOCK, params: [OWNER] });
        expect(lock).toEqual({ text: JOB_LOCK, params: ['job-1', OWNER] });
        expect(choice).toEqual({ text: CHOICE, params: ['job-1', OWNER] });
        expect(rowStep[0]?.text).toMatch(/^insert into author_handles/i);
        expect(control.txStatements()).toHaveLength(control.statements().length);
    });

    it.each([[[CHOSEN]], [[]]])('donates exactly the choice that the job row returned: %j', async (choice) => {
        const control = createFakeDb();
        seed(control, [{ id: 'job-1' }], [{ publishRecipeIds: choice }]);

        await eraseRowsForJob(control.db, OWNER, 'job-1');

        const flip = control.statements().find((s) => /^update recipes set visibility/i.test(s.text));
        expect(flip?.params[0]).toBe(JSON.stringify(choice));
    });

    it.each([
        ['the job lock returns no row', [], [{ publishRecipeIds: [CHOSEN] }], 2],
        ['the choice returns no row', [{ id: 'job-1' }], [], 3],
    ])('rejects inside its transaction, with nothing donated or deleted, when %s', async (_l, lock, choice, sent) => {
        const control = createFakeDb();
        seed(control, lock, choice);

        const outcome = await eraseRowsForJob(control.db, OWNER, 'job-1').catch((e: unknown) => e);

        expect(isErasureJobNotActiveError(outcome)).toBe(true);
        expect(outcome).toMatchObject({ ownerId: OWNER, during: 'rowStep' });
        expect(control.rejectedTransactions()).toBe(1);
        expect(control.statements()).toHaveLength(sent);
    });
});

// ── ADR-0040: the test-principal reset, carried on the same queue ─────────────────────────────────────

describe('purgeTestPrincipalRows (ADR-0040 — TOTAL, repeatable purge of a registered test principal)', () => {
    /** Run the purge against a fresh fake and return what it issued. */
    const purge = async (): Promise<FakeDbControl> => {
        const control = createFakeDb();

        await purgeTestPrincipalRows(control.db, OWNER);

        return control;
    };

    /** Index of the first statement matching `pattern`, asserted present. */
    const indexOf = (control: FakeDbControl, pattern: RegExp): number => {
        const index = control.statements().findIndex((s) => pattern.test(s.text));

        expect(index, `no statement matched ${String(pattern)}`).toBeGreaterThanOrEqual(0);

        return index;
    };

    it('runs every statement inside ONE transaction', async () => {
        const control = await purge();

        expect(control.transactionCount()).toBe(1);
        expect(control.statements().length).toBeGreaterThan(8);
        expect(control.txStatements()).toHaveLength(control.statements().length);
    });

    // 0090: a test principal's statement records are relabelled, never deleted: the trigger refuses every DELETE.
    it('swaps the account of every statement record to one erased token BEFORE the recipe delete, and never deletes a record', async () => {
        const control = await purge();
        const statements = control.statements();
        const swapIndex = statements.findIndex((s) =>
            /^update recipe_statement_attestations\s+set account_id/i.test(s.text),
        );

        expect(swapIndex).toBeGreaterThanOrEqual(0);
        expect(swapIndex).toBeLessThan(indexOf(control, /^delete from recipes\b/i));
        expect(statements[swapIndex]?.text).toMatch(/where account_id = \$\d$/i);
        expect(statements[swapIndex]?.params).toEqual([expect.stringMatching(/^erased_[0-9a-f]{32}$/), OWNER]);
        expect(statements.some((s) => /delete from recipe_statement_attestations/i.test(s.text))).toBe(false);
    });

    it('swaps the actor of every source-correction record to one erased token BEFORE the recipe delete', async () => {
        const control = await purge();
        const statements = control.statements();
        const swapIndex = statements.findIndex((s) =>
            /^update recipe_source_corrections\s+set actor_account_id/i.test(s.text),
        );

        expect(swapIndex).toBeGreaterThanOrEqual(0);
        expect(swapIndex).toBeLessThan(indexOf(control, /^delete from recipes\b/i));
        expect(statements[swapIndex]?.params).toEqual([expect.stringMatching(/^erased_[0-9a-f]{32}$/), OWNER]);
    });

    it('swaps the actor of every hold-clear record to one erased token BEFORE the recipe delete', async () => {
        const control = await purge();
        const statements = control.statements();
        const swapIndex = statements.findIndex((s) =>
            /^update recipe_source_hold_clears\s+set actor_account_id/i.test(s.text),
        );

        expect(swapIndex).toBeGreaterThanOrEqual(0);
        expect(swapIndex).toBeLessThan(indexOf(control, /^delete from recipes\b/i));
        expect(statements[swapIndex]?.params).toEqual([expect.stringMatching(/^erased_[0-9a-f]{32}$/), OWNER]);
    });

    it('deletes EVERY recipe the principal owns — no public carve-out, no status axis, no tombstone filter', async () => {
        const control = await purge();
        const deletes = control.statements().filter((s) => /^delete from recipes\b/i.test(s.text));

        expect(deletes).toHaveLength(1);
        // Mutation lens: erasure's `NOT (visibility = 'public' AND status = 'published')` pasted in here would KEEP
        // a test principal's public recipe — a fixture surviving into the next run and into real users' search.
        expect(deletes[0]?.text).toMatch(/^delete from recipes where owner_id = \$\d$/i);
        expect(deletes[0]?.params).toEqual([OWNER]);
    });

    it('pseudonymizes nothing — every user-keyed row is deleted, not rewritten', async () => {
        const control = await purge();

        for (const statement of control.statements()) {
            expect(statement.text).not.toMatch(/author_handle\s*=|editor_handle\s*=|source_owner_handle\s*=/i);
            expect(statement.text).not.toMatch(/set\s+user_id\s*=\s*null/i);
            expect(statement.text).not.toMatch(/query_text\s*=\s*null/i);
        }
    });

    it('deletes the principal’s ratings on ANY recipe BEFORE its recipes go, never writing the aggregate by hand', async () => {
        const control = await purge();
        const ratings = control.statements().filter((s) => /recipe_ratings/i.test(s.text));

        expect(ratings).toHaveLength(1);
        expect(ratings[0]?.text).toMatch(/^delete from recipe_ratings where user_id = \$\d$/i);
        expect(indexOf(control, /^delete from recipe_ratings/i)).toBeLessThan(
            indexOf(control, /^delete from recipes\b/i),
        );

        for (const statement of control.statements()) {
            expect(statement.text).not.toMatch(/(average_rating|rating_count)\s*=/i);
        }
    });

    it('detaches OTHER owners’ clones of the principal’s recipes BEFORE the recipe delete (NO ACTION FK)', async () => {
        const control = await purge();
        const detach = control.statements().find((s) => /set cloned_from_id = null/i.test(s.text));

        expect(detach?.text).toMatch(/cloned_from_id in \(select id from recipes where owner_id = \$\d\)/i);
        // Every one of the principal's recipes is deleted, so the survivors are exactly the OTHER owners' rows.
        expect(detach?.text).toMatch(/owner_id <> \$\d/i);
        expect(detach?.params).toEqual([OWNER, OWNER]);
        expect(indexOf(control, /set cloned_from_id = null/i)).toBeLessThan(
            indexOf(control, /^delete from recipes\b/i),
        );
    });

    it('deletes collections, the author_handles row and parse jobs by the principal’s id', async () => {
        const control = await purge();

        for (const pattern of [
            /^delete from collections where owner_id = \$\d$/i,
            /^delete from author_handles where user_id = \$\d$/i,
            /^delete from recipe_parse_jobs where owner_id = \$\d$/i,
        ]) {
            const matches = control.statements().filter((s) => pattern.test(s.text));

            expect(matches, String(pattern)).toHaveLength(1);
            expect(matches[0]?.params).toEqual([OWNER]);
        }
    });

    it('⛔ deletes the principal’s import allowance ledger, so a reset principal starts a run with a full allowance', async () => {
        // The ledger outlives a run by up to 24 h. A purge that left it would make the k6 pool and every deployed
        // fixture user that pastes hit `429 IMPORT_QUOTA_EXCEEDED` on a repeat run within the day.
        const control = await purge();
        const ledger = control.statements().filter((s) => /import_allowance_events/i.test(s.text));

        expect(ledger).toHaveLength(1);
        expect(ledger[0]?.text).toMatch(/^delete from import_allowance_events where user_id = \$\d$/i);
        expect(ledger[0]?.params).toEqual([OWNER]);
    });

    it('⛔ deletes the principal’s bulk imports, so a reset principal starts a run with no half-finished import', async () => {
        const control = await purge();
        const imports = control.statements().filter((s) => /recipe_import/i.test(s.text));

        expect(imports).toHaveLength(1);
        expect(imports[0]?.text).toMatch(/^delete from recipe_imports where user_id = \$\d$/i);
        expect(imports[0]?.params).toEqual([OWNER]);
    });

    it('deletes the principal’s public-version jobs', async () => {
        const control = await purge();
        const jobs = control.statements().filter((s) => /public_version_jobs/i.test(s.text));

        expect(jobs).toHaveLength(1);
        expect(jobs[0]?.text).toMatch(/^delete from public_version_jobs where user_id = \$\d$/i);
        expect(jobs[0]?.params).toEqual([OWNER]);
    });

    it('deletes the principal’s private-food bindings ONLY when unreferenced, and only AFTER its own recipes go', async () => {
        const control = await purge();
        const foods = control.statements().filter((s) => /delete from food_lookups\b/i.test(s.text));

        expect(foods).toHaveLength(1);
        expect(foods[0]?.text).toMatch(/food_owner_id = \$\d/i);
        expect(foods[0]?.text).toMatch(/not exists \(select 1 from ingredients i where i\.food_lookup_id = fl\.id\)/i);
        expect(foods[0]?.params).toEqual([OWNER]);
        // After the recipe delete: the principal's OWN lines stop referencing its bindings only once its
        // recipes are gone. ⛔ Under 0051 that ordering is no longer merely desirable — `food_lookup_id` is
        // `ON DELETE RESTRICT`, so a binding delete that ran FIRST would be REFUSED by the database and
        // fail the whole purge transaction.
        expect(indexOf(control, /delete from food_lookups\b/i)).toBeGreaterThan(
            indexOf(control, /^delete from recipes\b/i),
        );
        // ⛔ And no statement deletes a recipe LINE directly — `ingredients` is the line table now, so that
        // would remove every cook's lines rather than one principal's private foods.
        expect(control.statements().filter((s) => /^\s*delete from ingredients\b/i.test(s.text))).toEqual([]);
    });

    it('DELETES analytics events by user id and never touches the recipe-keyed counts', async () => {
        const control = await purge();
        const events = control.statements().filter((s) => /analytics_events/i.test(s.text));

        expect(events).toHaveLength(1);
        expect(events[0]?.text).toMatch(/^delete from analytics_events where user_id = \$\d$/i);

        for (const statement of control.statements()) {
            expect(statement.text).not.toMatch(/recipe_impact_signals/i);
        }
    });

    describe.each(['ingredient_resolution_mappings', 'ingredient_parse_corrections'])('%s', (table) => {
        it('nulls every successor pointer INTO the doomed set before deleting the set', async () => {
            const control = await purge();
            const statements = control.statements().filter((s) => new RegExp(`\\b${table}\\b`, 'i').test(s.text));
            const detach = statements.findIndex((s) =>
                new RegExp(`^with recursive .* update ${table} set superseded_by = null`, 'i').test(s.text),
            );
            const remove = statements.findIndex((s) =>
                new RegExp(`^with recursive .* delete from ${table}\\b`, 'i').test(s.text),
            );

            expect(detach).toBeGreaterThanOrEqual(0);
            expect(remove).toBeGreaterThanOrEqual(0);
            // `superseded_by` is NO ACTION: another row naming a doomed row as its successor makes the delete throw.
            expect(detach).toBeLessThan(remove);
            expect(statements[detach]?.text).toMatch(/where superseded_by in \(select id from doomed\)/i);
            // Retirement is KEPT: only the pointer goes (supersession_coherent allows NULL with superseded_at set).
            expect(statements[detach]?.text).not.toMatch(/superseded_at/i);
        });

        it('deletes the principal’s rows AND every corroboration binding citing one, transitively', async () => {
            const control = await purge();
            const remove = control
                .statements()
                .find((s) => new RegExp(`^with recursive .* delete from ${table}\\b`, 'i').test(s.text));

            // The seed is the principal's own rows…
            expect(remove?.text).toMatch(new RegExp(`select id from ${table} where user_id = \\$\\d`, 'i'));
            // …closed over BOTH citation columns (corroboration_cites_both makes them non-nullable on a binding, so a
            // binding citing a doomed row can only be deleted, never detached). Mutation lens: drop either column and
            // a binding citing the principal through it FK-fails the delete.
            expect(remove?.text).toMatch(/corroborated_a = doomed\.id/i);
            expect(remove?.text).toMatch(/corroborated_b = doomed\.id/i);
            expect(remove?.text).toMatch(/where id in \(select id from doomed\)/i);
            expect(remove?.params).toEqual([OWNER]);
        });
    });

    it('⛔ never touches the exempt tables — the registry, the reset job, or the erasure legal record', async () => {
        const control = await purge();

        for (const statement of control.statements()) {
            expect(statement.text).not.toMatch(/test_principals|test_reset_jobs|account_erasure_jobs/i);
        }
    });

    it('does not hand-delete rows the FK cascade already removes', async () => {
        const control = await purge();
        const cascaded =
            /delete from (recipe_steps|ingredients|recipe_photos|recipe_versions|recipe_collections|recipe_version_pending_archives|recipe_parse_job_lines)/i;

        for (const statement of control.statements()) {
            expect(statement.text).not.toMatch(cascaded);
        }
    });

    it('propagates a failure so the transaction rolls back', async () => {
        const control = createFakeDb();
        control.failExecuteAt(0, new Error('deadlock detected'));

        await expect(purgeTestPrincipalRows(control.db, OWNER)).rejects.toThrow('deadlock detected');
    });
});

describe('test-reset job lifecycle', () => {
    it('⛔ claims ONLY a QUEUED job, by user id, marking it running and returning the attempt it counted', async () => {
        // A delivery that could claim a RUNNING job would let a genuine SQS duplicate re-run the purge beside the
        // first — and the later purge's statements would delete writes from a test run that started after the first
        // delivery marked the job completed (LOW-5). `running` means an invocation owns the job; only the sweeper,
        // once that invocation is provably dead, hands it back to `queued`.
        const control = createFakeDb();
        control.enqueue({ rows: [{ id: 'reset-1', attempts: 3 }] });

        expect(await claimTestResetJob(control.db, OWNER)).toEqual({ id: 'reset-1', attempts: 3 });

        const [statement] = control.statements();
        expect(statement?.text).toMatch(/^update test_reset_jobs set status = 'running', attempts = attempts \+ 1/i);
        expect(statement?.text).toMatch(/where user_id = \$\d and status = 'queued'/i);
        expect(statement?.text).not.toMatch(/'running'\)/i);
        expect(statement?.text).toMatch(/returning id, attempts$/i);
        expect(statement?.params).toEqual([OWNER]);
    });

    it('returns undefined when the principal has no QUEUED job', async () => {
        const control = createFakeDb();
        control.enqueue({ rows: [] });

        expect(await claimTestResetJob(control.db, OWNER)).toBeUndefined();
    });

    it('reads job existence in ANY status, and registry membership, by user id', async () => {
        const control = createFakeDb();
        control.enqueue({ rows: [{ exists: 1 }] }, { rows: [] });

        expect(await testResetJobExistsForUser(control.db, OWNER)).toBe(true);
        expect(await isRegisteredTestPrincipal(control.db, OWNER)).toBe(false);

        const [jobs, registry] = control.statements();
        expect(jobs?.text).toMatch(/^select 1 from test_reset_jobs where user_id = \$\d limit 1$/i);
        expect(jobs?.text).not.toMatch(/status/i);
        expect(registry?.text).toMatch(/^select 1 from test_principals where user_id = \$\d limit 1$/i);
    });

    it('⛔ completes ONLY the claim it holds — guarded on running AND the claimed attempt — and says whether it did', async () => {
        const control = createFakeDb();
        control.enqueue({ rows: [{ id: 'reset-1' }] }, { rows: [] });

        expect(await markTestResetJobCompleted(control.db, { id: 'reset-1', attempts: 2 })).toBe(true);
        // A newer claim (the sweeper re-queued a job this invocation was presumed dead on) owns the row now.
        expect(await markTestResetJobCompleted(control.db, { id: 'reset-1', attempts: 2 })).toBe(false);

        const [statement] = control.statements();
        expect(statement?.text).toMatch(
            /^update test_reset_jobs set status = 'completed', last_error = null, updated_at = now\(\) where id = \$\d and status = 'running' and attempts = \$\d returning id$/i,
        );
        expect(statement?.params).toEqual(['reset-1', 2]);
    });

    it('⛔ records the error by RELEASING its own claim back to queued, truncated, so SQS’s retry can re-claim it', async () => {
        // Leaving the row `running` would make every redelivery of a failed purge claim nothing and acknowledge
        // itself as a duplicate — the fast retry would become a 15-minute sweeper wait and the DLQ would never fill.
        const control = createFakeDb();

        await recordTestResetJobError(control.db, { id: 'reset-1', attempts: 2 }, new Error('x'.repeat(5000)));

        const [statement] = control.statements();

        if (statement === undefined) {
            throw new Error('recordTestResetJobError issued no statement');
        }

        expect(statement.text).toMatch(/^update test_reset_jobs set status = 'queued', last_error = \$\d/i);
        expect(statement.text).toMatch(/where id = \$\d and status = 'running' and attempts = \$\d$/i);
        expect(statement.text).not.toMatch(/'failed'|'completed'/i);
        expect((statement.params[0] as string).length).toBe(1000);
        expect(statement.params.slice(1)).toEqual(['reset-1', 2]);
    });
});

describe('eraseOwnerObjects (ADR-0040 — the whole owner prefix, for a purge that keeps nothing)', () => {
    it('sweeps recipes/{owner}/ page by page and returns the total', async () => {
        const send = vi
            .fn()
            .mockResolvedValueOnce({
                Contents: [{ Key: `recipes/${OWNER}/a/1.jpg` }],
                IsTruncated: true,
                NextContinuationToken: 't1',
            })
            .mockResolvedValueOnce({})
            .mockResolvedValueOnce({ Contents: [{ Key: `recipes/${OWNER}/b/versions/1.json` }], IsTruncated: false })
            .mockResolvedValueOnce({});

        expect(await eraseOwnerObjects(asClient(send), 'media-bucket', OWNER, null)).toBe(2);

        const lists = send.mock.calls.filter((call) => commandName(call[0]) === 'ListObjectsV2');
        expect(lists.map((call) => listInput(call[0]).Prefix)).toEqual([`recipes/${OWNER}/`, `recipes/${OWNER}/`]);
        expect(listInput(lists[1]?.[0]).ContinuationToken).toBe('t1');
    });

    it.each([
        ['blank', ''],
        ['a slug', 'owner-1'],
        ['the bucket prefix', 'recipes'],
    ])('refuses an owner that is %s rather than widening the prefix toward the whole bucket', async (_label, owner) => {
        const send = vi.fn();

        await expect(eraseOwnerObjects(asClient(send), 'media-bucket', owner, null)).rejects.toThrow(/ULID/);
        expect(send).not.toHaveBeenCalled();
    });

    it('throws when S3 reports per-key delete errors — a 200 with Errors is NOT success', async () => {
        const send = vi
            .fn()
            .mockResolvedValueOnce({ Contents: [{ Key: `recipes/${OWNER}/a/1.jpg` }], IsTruncated: false })
            .mockResolvedValueOnce({ Errors: [{ Key: `recipes/${OWNER}/a/1.jpg`, Code: 'AccessDenied' }] });

        await expect(eraseOwnerObjects(asClient(send), 'media-bucket', OWNER, null)).rejects.toThrow(/AccessDenied/);
    });
});

describe('handler — dispatch over the queue’s message kinds (ADR-0040)', () => {
    beforeEach(() => {
        process.env['RECIPE_MEDIA_BUCKET'] = 'media-bucket';
        process.env['RECIPE_ARCHIVE_BUCKET'] = 'archive-bucket';
        s3Send.mockResolvedValue({ IsTruncated: false });
    });

    afterEach(() => {
        delete process.env['RECIPE_MEDIA_BUCKET'];
        delete process.env['RECIPE_ARCHIVE_BUCKET'];
    });

    it.each([
        ['a misspelled kind', 'testPrincipalRest'],
        ['a future kind', 'accountExport'],
        ['a non-string kind', 7],
        ['a null kind', null],
    ])('FAILS the delivery on %s — never acks it and never erases', async (_label, kind) => {
        const control = createFakeDb();
        vi.mocked(getRecipeDbMock).mockReturnValue(control.db as never);
        const event: SQSEvent = {
            Records: [makeSqsRecord(JSON.stringify({ kind, ownerId: OWNER, requestedAt: '2026-09-13T00:00:00.000Z' }))],
        };

        const outcome = await runHandler(event).catch((error: unknown) => error);

        expect(isInvalidErasureMessageError(outcome)).toBe(true);
        expect(control.statements()).toEqual([]);
        expect(s3Send).not.toHaveBeenCalled();
    });

    it('honours a body with NO kind as an erasure (every pre-ADR-0040 message)', async () => {
        const control = createFakeDb();
        control.enqueue({ rows: [] }, { rows: [{ exists: 1 }] });
        vi.mocked(getRecipeDbMock).mockReturnValue(control.db as never);

        await runHandler(makeErasureEvent({ ownerId: OWNER }));

        expect(control.statements()[0]?.text).toMatch(/^update account_erasure_jobs/i);
        expect(control.statements().some((s) => /test_reset_jobs set status/i.test(s.text))).toBe(false);
    });

    it('routes an explicit accountErasure kind to the erasure path', async () => {
        const control = createFakeDb();
        control.enqueue({ rows: [] }, { rows: [{ exists: 1 }] });
        vi.mocked(getRecipeDbMock).mockReturnValue(control.db as never);

        await runHandler(makeErasureEvent({ kind: 'accountErasure', ownerId: OWNER }));

        expect(control.statements()[0]?.text).toMatch(/^update account_erasure_jobs/i);
    });

    it('routes a testPrincipalReset kind to the reset path, never claiming an erasure job', async () => {
        const control = createFakeDb();
        control.enqueue({ rows: [] }, { rows: [{ exists: 1 }] });
        vi.mocked(getRecipeDbMock).mockReturnValue(control.db as never);

        await runHandler(makeTestPrincipalResetEvent({ ownerId: OWNER }));

        expect(control.statements()[0]?.text).toMatch(/^update test_reset_jobs set status = 'running'/i);
        expect(control.statements().some((s) => /account_erasure_jobs/i.test(s.text))).toBe(false);
    });

    it.each([
        ['absent', undefined],
        ['a slug', 'owner-1'],
        ['blank', ''],
    ])('rejects a reset whose ownerId is %s before touching the database', async (_label, ownerId) => {
        const control = createFakeDb();
        vi.mocked(getRecipeDbMock).mockReturnValue(control.db as never);
        const event: SQSEvent = {
            Records: [makeSqsRecord(JSON.stringify({ kind: 'testPrincipalReset', ownerId, requestedAt: 'x' }))],
        };

        const outcome = await runHandler(event).catch((error: unknown) => error);

        expect(isInvalidErasureMessageError(outcome)).toBe(true);
        expect(control.statements()).toEqual([]);
    });
});

describe('handler — the test-principal reset path (ADR-0040)', () => {
    /** Statements one purge issues — MEASURED, for the same reason the erasure suite measures its own. */
    let purgeStatementCount = 0;

    beforeAll(async () => {
        const probe = createFakeDb();

        await purgeTestPrincipalRows(probe.db, OWNER);
        purgeStatementCount = probe.statements().length;

        expect(purgeStatementCount).toBeGreaterThan(0);
    });

    /**
     * Seed the happy path: claim → registry hit → the purge → mark completed.
     *
     * @param control - The fake to seed.
     * @sideEffect Enqueues results on the fake.
     */
    const seedReset = (control: FakeDbControl, keyRows: unknown[] = []): void => {
        control.enqueue({ rows: [{ id: 'reset-1', attempts: 1 }] }, { rows: [{ exists: 1 }] });

        for (let i = 0; i < purgeStatementCount; i += 1) {
            control.enqueue({ rows: [] });
        }

        control.enqueue({ rows: keyRows }); // the principal's media key

        // The completion's `RETURNING id`: this invocation still holds its claim.
        control.enqueue({ rows: [{ id: 'reset-1' }] });
    };

    let control: FakeDbControl;

    beforeEach(() => {
        process.env['RECIPE_MEDIA_BUCKET'] = 'media-bucket';
        process.env['RECIPE_ARCHIVE_BUCKET'] = 'archive-bucket';
        control = createFakeDb();
        seedReset(control);
        vi.mocked(getRecipeDbMock).mockReturnValue(control.db as never);
        s3Send.mockImplementation(() => {
            timeline.push('s3');

            return Promise.resolve({ IsTruncated: false });
        });
        cdnInvalidate.mockImplementation(() => {
            timeline.push('cdn');

            return Promise.resolve(undefined);
        });
    });

    afterEach(() => {
        delete process.env['RECIPE_MEDIA_BUCKET'];
        delete process.env['RECIPE_ARCHIVE_BUCKET'];
    });

    it('empties both key forms in both buckets and purges both CDN paths for a principal with a media key', async () => {
        const keyed = createFakeDb();
        seedReset(keyed, [{ media_key: OWNER_MEDIA_KEY }]);
        vi.mocked(getRecipeDbMock).mockReturnValue(keyed.db);

        await runHandler(makeTestPrincipalResetEvent({ ownerId: OWNER }));

        const swept = s3Send.mock.calls.map((call) => {
            const { Bucket, Prefix } = listInput(call[0]);

            return `${Bucket ?? ''} ${Prefix ?? ''}`;
        });
        expect(swept).toEqual([
            `media-bucket recipes/${OWNER}/`,
            `media-bucket recipes/${OWNER_MEDIA_KEY}/`,
            `archive-bucket recipes/${OWNER}/`,
            `archive-bucket recipes/${OWNER_MEDIA_KEY}/`,
        ]);
        expect(cdnInvalidate).toHaveBeenCalledWith([`/recipes/${OWNER}/*`, `/recipes/${OWNER_MEDIA_KEY}/*`]);
    });

    it('claims the job, re-checks the registry, purges, sweeps both buckets, purges the CDN, THEN completes', async () => {
        await runHandler(makeTestPrincipalResetEvent({ ownerId: OWNER }));

        const claim = timelineIndex(/^db:update test_reset_jobs set status = 'running'/i);
        const registry = timelineIndex(/^db:select 1 from test_principals/i);
        const firstPurge = timelineIndex(/^db:delete from recipe_ratings/i);
        const recipeDelete = timelineIndex(/^db:delete from recipes\b/i);
        const firstSweep = timeline.indexOf('s3');
        const lastSweep = timeline.lastIndexOf('s3');
        const cdn = timeline.indexOf('cdn');
        const completed = timelineIndex(/^db:update test_reset_jobs set status = 'completed'/i);

        expect([claim, registry, firstPurge, recipeDelete, firstSweep, cdn, completed].every((i) => i >= 0)).toBe(true);
        expect(claim).toBeLessThan(registry);
        expect(registry).toBeLessThan(firstPurge);
        expect(recipeDelete).toBeLessThan(firstSweep);
        expect(lastSweep).toBeLessThan(cdn);
        expect(cdn).toBeLessThan(completed);
        expect(control.statements().find((s) => /status = 'completed'/i.test(s.text))?.params).toEqual(['reset-1', 1]);
    });

    it('sweeps the WHOLE owner prefix in the media AND the archive bucket, and invalidates the owner path', async () => {
        await runHandler(makeTestPrincipalResetEvent({ ownerId: OWNER }));

        const listed = s3Send.mock.calls.map((call) => listInput(call[0]));

        expect(listed.map((input) => [input.Bucket, input.Prefix])).toEqual([
            ['media-bucket', `recipes/${OWNER}/`],
            ['archive-bucket', `recipes/${OWNER}/`],
        ]);
        expect(cdnInvalidate).toHaveBeenCalledWith([`/recipes/${OWNER}/*`]);
    });

    it('REFUSES and FAILS when the registry holds no row for the principal — deletes nothing, stays non-terminal', async () => {
        const unregistered = createFakeDb();
        unregistered.enqueue({ rows: [{ id: 'reset-1', attempts: 1 }] }, { rows: [] });
        vi.mocked(getRecipeDbMock).mockReturnValue(unregistered.db as never);

        const outcome = await runHandler(makeTestPrincipalResetEvent({ ownerId: OWNER })).catch(
            (error: unknown) => error,
        );

        expect(isMisroutedErasureMessageError(outcome)).toBe(true);
        expect(unregistered.statements().some((s) => /^delete\b/i.test(s.text))).toBe(false);
        expect(unregistered.transactionCount()).toBe(0);
        expect(s3Send).not.toHaveBeenCalled();
        expect(cdnInvalidate).not.toHaveBeenCalled();
        expect(unregistered.statements().some((s) => /status = 'completed'/i.test(s.text))).toBe(false);
        // Recorded on the job it claimed, non-terminally and RELEASED, so SQS retries re-claim it and the sweeper can
        // later give up.
        const annotation = unregistered.statements().find((s) => /last_error = /i.test(s.text));
        expect(annotation?.text).toMatch(/^update test_reset_jobs set status = 'queued'/i);
        expect(annotation?.params.slice(1)).toEqual(['reset-1', 1]);
    });

    it('REFUSES and FAILS a misrouted reset — no active job and no job row of any status in THIS database', async () => {
        const misrouted = createFakeDb();
        misrouted.enqueue({ rows: [] }, { rows: [] });
        vi.mocked(getRecipeDbMock).mockReturnValue(misrouted.db as never);

        const outcome = await runHandler(makeTestPrincipalResetEvent({ ownerId: OWNER })).catch(
            (error: unknown) => error,
        );

        expect(isMisroutedErasureMessageError(outcome)).toBe(true);
        expect(misrouted.statements()).toHaveLength(2);
        expect(misrouted.statements().some((s) => /test_principals/i.test(s.text))).toBe(false);
        expect(s3Send).not.toHaveBeenCalled();
    });

    it('acks a delivery that finds no QUEUED job but a row as a no-op — running elsewhere, or finished', async () => {
        // Unlike an erasure replay (whose owner's data is gone for good), a reset's owner is live again the moment
        // the job completes: a test run writes fixtures right after. Re-running the purge on a stale duplicate
        // delivery would delete that run's data mid-flight. Only an ACTIVE job authorizes a purge.
        const replay = createFakeDb();
        replay.enqueue({ rows: [] }, { rows: [{ exists: 1 }] });
        vi.mocked(getRecipeDbMock).mockReturnValue(replay.db as never);

        await expect(runHandler(makeTestPrincipalResetEvent({ ownerId: OWNER }))).resolves.toBeUndefined();

        expect(replay.statements()).toHaveLength(2);
        expect(replay.transactionCount()).toBe(0);
        expect(s3Send).not.toHaveBeenCalled();
        expect(cdnInvalidate).not.toHaveBeenCalled();
    });

    it('⛔ acknowledges, without recording an error, a purge whose completion finds its claim SUPERSEDED', async () => {
        // The sweeper handed a presumed-dead claim back to `queued` and a newer delivery claimed it: that delivery now
        // owns the job and will complete it. This one must neither mark it completed (the guard refuses) nor annotate
        // or re-queue it (which would release a claim it no longer holds) — and must not throw, which would redeliver.
        const superseded = createFakeDb();
        superseded.enqueue({ rows: [{ id: 'reset-1', attempts: 1 }] }, { rows: [{ exists: 1 }] });

        for (let i = 0; i < purgeStatementCount; i += 1) {
            superseded.enqueue({ rows: [] });
        }

        superseded.enqueue({ rows: [] });
        vi.mocked(getRecipeDbMock).mockReturnValue(superseded.db as never);

        await expect(runHandler(makeTestPrincipalResetEvent({ ownerId: OWNER }))).resolves.toBeUndefined();

        expect(superseded.statements().filter((s) => /status = 'completed'/i.test(s.text))).toHaveLength(1);
        expect(superseded.statements().some((s) => /set status = 'queued'/i.test(s.text))).toBe(false);
    });

    it('records last_error and rethrows when the S3 sweep fails, never completing', async () => {
        s3Send.mockReset();
        s3Send.mockRejectedValue(new Error('S3 down'));

        await expect(runHandler(makeTestPrincipalResetEvent({ ownerId: OWNER }))).rejects.toThrow(
            /S3 failed to delete/,
        );

        const annotation = control.statements().find((s) => /last_error = /i.test(s.text));
        expect(annotation?.text).toMatch(/^update test_reset_jobs/i);
        expect(annotation?.params[0]).toContain('S3 failed to delete');
        expect(annotation?.params[0]).not.toContain('recipes/');
        expect(control.statements().some((s) => /status = 'completed'/i.test(s.text))).toBe(false);
        expect(cdnInvalidate).not.toHaveBeenCalled();
    });

    it('records last_error and rethrows when the CDN purge fails — after BOTH sweeps already ran', async () => {
        cdnInvalidate.mockRejectedValueOnce(new Error('CloudFront throttled'));

        await expect(runHandler(makeTestPrincipalResetEvent({ ownerId: OWNER }))).rejects.toThrow(
            'CloudFront throttled',
        );

        expect(timeline.filter((entry) => entry === 's3')).toHaveLength(2);
        expect(control.statements().some((s) => /status = 'completed'/i.test(s.text))).toBe(false);
        expect(control.statements().find((s) => /last_error = /i.test(s.text))?.params[0]).toContain('CloudFront');
    });
});
