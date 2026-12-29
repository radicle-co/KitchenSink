/**
 * The account-erasure `handler` over a REAL drizzle session on a recording pool double (mocked database, DD12): each
 * statement that `TRACED` names, `begin` and `commit` included, in order with the storage and CDN calls. Only the connection,
 * S3 and the CDN are replaced. What the database does with a row is the LOCAL e2e tier's.
 */
import type { SQSEvent } from 'aws-lambda';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as S3Module from '@aws-sdk/client-s3';

const { dbHolder, calls, statements } = vi.hoisted(() => ({
    dbHolder: { db: undefined as NodePgDatabase | undefined },
    calls: [] as string[],
    statements: [] as string[],
}));

vi.mock('../../src/common/db.js', () => ({ getRecipeDb: () => dbHolder.db }));

vi.mock('../../src/common/cdnInvalidation.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../src/common/cdnInvalidation.js')>()),
    createCloudFrontInvalidation: () => ({
        invalidate: (): Promise<void> => {
            calls.push('cdn');

            return Promise.resolve();
        },
    }),
}));

vi.mock('@aws-sdk/client-s3', async (importOriginal) => {
    const actual = await importOriginal<typeof S3Module>();

    class RecordingS3Client {
        public send(command: { readonly input: { Bucket?: string; Prefix?: string } }): Promise<unknown> {
            calls.push(`s3 ${command.input.Bucket ?? ''} ${command.input.Prefix ?? ''}`);

            return Promise.resolve({ IsTruncated: false });
        }
    }

    return { ...actual, S3Client: RecordingS3Client };
});

import { eraseRecipeRows, handler, purgeTestPrincipalRows } from '../../src/handlers/accountErasureWorker.js';
import { makeErasureEvent } from '../../src/handlers/__fixtures__/messages.js';

const runHandler = handler as unknown as (event: SQSEvent) => Promise<void>;
const OWNER = '01JQ8N2X4RBV6WK3ZT5Y7A9C0P';
const DELETED = '00000000-0000-4000-8000-00000000e001';
const EARLIER = '00000000-0000-4000-8000-00000000e002';
const OWNER_KEY = '6f1c2b7a-3d4e-4f5a-9b6c-7d8e9f0a1b2c';
const DELETED_KEY = '0a9b8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d';
const EARLIER_KEY = '3c2b1a0f-9e8d-4c7b-a6f5-4e3d2c1b0a9f';

/** The statements the order assertion names, by their leading text; every other statement is left out of the trace. */
const TRACED: ReadonlyArray<readonly [string, RegExp]> = [
    ['claim', /^update account_erasure_jobs set status = 'running'/i],
    ['begin', /^begin/i],
    ['handle lock', /^select 1 from author_handles .* for update$/i],
    ['job lock', /^select id from account_erasure_jobs .* for update$/i],
    ['choice', /^update account_erasure_jobs as job/i],
    ['donate', /^update recipes set visibility/i],
    ['delete recipes', /^delete from recipes where .* returning id, media_key$/i],
    ['add to list', /^update account_erasure_jobs set removed_recipe_ids = coalesce/i],
    ['commit', /^commit/i],
    ['rollback', /^rollback$/i],
    ['read lists', /^select job\.removed_recipe_ids, job\.removed_media_keys/i],
    ['complete', /^update account_erasure_jobs set status = 'completed'/i],
    ['note error', /^update account_erasure_jobs set last_error/i],
];

/** A pool double that answers each statement by its text, with `completed` rows for the completion. */
function recordingPool(completed: readonly unknown[], lock: readonly unknown[] = [{ id: 'job-1' }]): Pool {
    const answers: ReadonlyArray<readonly [RegExp, readonly unknown[]]> = [
        [/^update account_erasure_jobs set status = 'running'/i, [{ id: 'job-1' }]],
        [/^select id from account_erasure_jobs/i, lock],
        [/^update account_erasure_jobs as job/i, [{ publishRecipeIds: [] }]],
        [/^delete from recipes where/i, [{ id: DELETED, media_key: DELETED_KEY }]],
        [
            /^select job\.removed_recipe_ids/i,
            [
                {
                    removed_recipe_ids: [DELETED, EARLIER],
                    removed_media_keys: { [DELETED]: DELETED_KEY, [EARLIER]: EARLIER_KEY },
                    owner_media_key: OWNER_KEY,
                },
            ],
        ],
        [/^update account_erasure_jobs set status = 'completed'/i, completed],
    ];

    // A statement sent on the pool runs outside the row transaction, whatever the code around it looks like, so the trace
    // says which of the two it came from.
    const queryOn =
        (prefix: string) =>
        (statement: string | { text: string }): Promise<{ rows: unknown[]; rowCount: number; fields: [] }> => {
            const text = (typeof statement === 'string' ? statement : statement.text).replace(/\s+/g, ' ').trim();
            const traced = TRACED.find(([, pattern]) => pattern.test(text));

            statements.push(text);

            if (traced) {
                calls.push(`${prefix}${traced[0]}`);
            }

            const rows = [...(answers.find(([pattern]) => pattern.test(text))?.[1] ?? [])];

            return Promise.resolve({ rows, rowCount: rows.length, fields: [] });
        };

    const client = { query: queryOn(''), release: (): void => undefined };
    // drizzle takes a client of its own for a transaction only when the class name holds `Pool`.
    class RecordingPool {
        public readonly query = queryOn('pool: ');
        public readonly connect = (): Promise<typeof client> => Promise.resolve(client);
    }

    // The one cast: drizzle's `NodePgClient` is a class union, and this double implements `query` and `connect`, which is
    // everything drizzle's session calls. No `pg` value is imported, so no socket can open (DD12).
    return new RecordingPool() as unknown as Pool;
}

const rowStep = [
    'pool: claim',
    'begin',
    'handle lock',
    'job lock',
    'choice',
    'donate',
    'delete recipes',
    'add to list',
    'commit',
    'pool: read lists',
];
const sweep = [
    [DELETED, DELETED_KEY],
    [EARLIER, EARLIER_KEY],
].flatMap(([id, key]) => [
    `s3 media recipes/${OWNER}/${id}/`,
    `s3 archive recipes/${OWNER}/${id}/`,
    `s3 media recipes/${OWNER_KEY}/${key}/`,
    `s3 archive recipes/${OWNER_KEY}/${key}/`,
]);

describe('account erasure — the order of one run', () => {
    beforeEach(() => {
        calls.length = 0;
        process.env['STAGE'] = 'test';
        process.env['RECIPE_MEDIA_BUCKET'] = 'media';
        process.env['RECIPE_ARCHIVE_BUCKET'] = 'archive';
    });

    afterEach(() => {
        delete process.env['STAGE'];
        delete process.env['RECIPE_MEDIA_BUCKET'];
        delete process.env['RECIPE_ARCHIVE_BUCKET'];
    });

    it('deletes and saves the ids in one transaction, reads every list after it, sweeps them, then completes', async () => {
        dbHolder.db = drizzle(recordingPool([{ id: 'job-1' }]));

        await runHandler(makeErasureEvent({ ownerId: OWNER }));

        expect(calls).toEqual([...rowStep, ...sweep, 'cdn', 'pool: complete']);
    });

    it('rolls back and touches no file when the job is no longer active at the job lock', async () => {
        dbHolder.db = drizzle(recordingPool([{ id: 'job-1' }], []));

        await expect(runHandler(makeErasureEvent({ ownerId: OWNER }))).rejects.toMatchObject({ during: 'rowStep' });
        expect(calls).toEqual(['pool: claim', 'begin', 'handle lock', 'job lock', 'rollback']);
    });

    it('rejects, with no error note, when the completion matched no row', async () => {
        dbHolder.db = drizzle(recordingPool([]));

        await expect(runHandler(makeErasureEvent({ ownerId: OWNER }))).rejects.toMatchObject({ during: 'completion' });
        expect(calls).toEqual([...rowStep, ...sweep, 'cdn', 'pool: complete']);
    });
});

describe('the public-version jobs in the row transaction', () => {
    beforeEach(() => {
        statements.length = 0;
    });

    // A save or a running worker takes a job's holder (the recipe or the import item) before the job, so both sweeps do.
    it.each([
        ['account erasure', (db: NodePgDatabase) => eraseRecipeRows(db, OWNER, [])],
        ['the test-principal purge', (db: NodePgDatabase) => purgeTestPrincipalRows(db, OWNER)],
    ])('%s deletes the jobs after the recipes and the imports', async (_name, run) => {
        await run(drizzle(recordingPool([])));

        const at = (pattern: RegExp): number => statements.findIndex((text) => pattern.test(text));
        const recipes = at(/^delete from recipes where/i);
        const imports = at(/^delete from recipe_imports where/i);
        const jobs = at(/^delete from public_version_jobs where/i);

        expect(Math.min(recipes, imports)).toBeGreaterThanOrEqual(0);
        expect(jobs).toBeGreaterThan(Math.max(recipes, imports));
    });
});
