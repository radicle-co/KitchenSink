/**
 * A repeated account erasure, driven through the REAL `handler` on the real schema (as `recipe_app`, ADR-0039) and real S3
 * (LocalStack). The guarantee: a job says `completed` only after the files of every recipe that any erasure of that cook
 * deleted are gone from BOTH buckets.
 *
 * Only `common/db.js` (the RDS-IAM connection) and the CloudFront client are replaced, as in
 * `testPrincipalReset.e2e.test.ts`. A file step is made to fail by naming a bucket that does not exist. A job fails only
 * through the sweeper's own `abandonExhaustedJob`, and a new request is the insert the route makes.
 *
 * One case also holds what a single erasure does with a public recipe that the cook deleted, and what it leaves standing.
 */
import type { SQSEvent } from 'aws-lambda';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as S3Module from '@aws-sdk/client-s3';
import {
    CreateBucketCommand,
    DeleteObjectCommand,
    ListObjectsV2Command,
    PutObjectCommand,
    S3Client,
} from '@aws-sdk/client-s3';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { PRIVATE_ONLY_SOURCE_KEYS_JSON, recipeIdPrefix } from '@kitchensink/recipe-core';
import { sql } from 'drizzle-orm';
import pg from 'pg';

const { dbHolder, cloudFrontSend } = vi.hoisted(() => ({
    dbHolder: { db: undefined as NodePgDatabase | undefined },
    cloudFrontSend: vi.fn(),
}));

vi.mock('../../../src/common/db.js', () => ({
    getRecipeDb: (): NodePgDatabase => {
        if (dbHolder.db === undefined) {
            throw new Error('test setup: the recipe database handle was not initialised');
        }

        return dbHolder.db;
    },
}));

vi.mock('@aws-sdk/client-cloudfront', () => ({
    CloudFrontClient: vi.fn(function () {
        return { send: cloudFrontSend };
    }),
    CreateInvalidationCommand: vi.fn(function (input: unknown) {
        return { input };
    }),
}));

vi.mock('@aws-sdk/client-s3', async (importOriginal) => {
    const actual = await importOriginal<typeof S3Module>();

    class LocalStackS3Client extends actual.S3Client {
        constructor(config: ConstructorParameters<typeof actual.S3Client>[0] = {}) {
            super({
                ...config,
                endpoint: process.env['S3_ENDPOINT'],
                forcePathStyle: true,
                region: process.env['AWS_REGION'] ?? 'us-east-1',
                credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
            });
        }
    }

    return { ...actual, S3Client: LocalStackS3Client };
});

import {
    claimErasureJob,
    eraseRecipeRows,
    handler,
    markErasureJobCompleted,
} from '../../../src/handlers/accountErasureWorker.js';
import { handler as orphanSweepHandler } from '../../../src/handlers/erasureOrphanSweeper.js';
import { abandonExhaustedJob } from '../../../src/handlers/erasureSweeper.js';
import { makeErasureEvent } from '../../../src/handlers/__fixtures__/messages.js';
import { recipeWorkersDb } from '../roleDb.js';

const roleDb = recipeWorkersDb();
const COOK = '01JTESTREPEATC00K000000000';
const OTHER_COOK = '01JTESTREPEATC00K000000001';
const RUN_ID = String(Date.now());
const MEDIA_BUCKET = `recipe-workers-repeat-media-${RUN_ID}`;
const ARCHIVE_BUCKET = `recipe-workers-repeat-archive-${RUN_ID}`;
const MISSING_BUCKET = `recipe-workers-repeat-missing-${RUN_ID}`;

const runHandler = handler as unknown as (event: SQSEvent) => Promise<void>;
const runOrphanSweep = orphanSweepHandler;

interface RecipeOptions {
    readonly visibility?: 'public' | 'private';
}

type JobRow = {
    readonly status: string;
    readonly trigger_source: string;
    readonly publish_recipe_ids: string[] | null;
};

describe('a repeated account erasure — the real handler on the real schema', () => {
    let pool: pg.Pool;
    let db: NodePgDatabase;
    let s3: S3Client;

    beforeAll(async () => {
        pool = new pg.Pool({ connectionString: roleDb.appUrl });
        db = drizzle(pool);
        dbHolder.db = db;
        s3 = new S3Client({});
        await s3.send(new CreateBucketCommand({ Bucket: MEDIA_BUCKET }));
        await s3.send(new CreateBucketCommand({ Bucket: ARCHIVE_BUCKET }));
    });

    beforeEach(async () => {
        await roleDb.truncate();
        cloudFrontSend.mockReset();
        cloudFrontSend.mockResolvedValue({});
        process.env['RECIPE_MEDIA_BUCKET'] = MEDIA_BUCKET;
        process.env['RECIPE_ARCHIVE_BUCKET'] = ARCHIVE_BUCKET;
        delete process.env['MEDIA_DISTRIBUTION_ID'];
        await emptyBuckets();
    });

    afterEach(async () => {
        delete process.env['RECIPE_MEDIA_BUCKET'];
        delete process.env['RECIPE_ARCHIVE_BUCKET'];
        delete process.env['MEDIA_DISTRIBUTION_ID'];
        await roleDb.truncate();
    });

    afterAll(async () => {
        s3.destroy();
        dbHolder.db = undefined;
        await pool.end();
    });

    /** Both files of one recipe: a photo in the media bucket and a version in the archive bucket. */
    async function putFiles(ownerId: string, recipeId: string): Promise<void> {
        const prefix = recipeIdPrefix(ownerId, recipeId);

        await s3.send(new PutObjectCommand({ Bucket: MEDIA_BUCKET, Key: `${prefix}photo.jpg`, Body: 'p' }));
        await s3.send(new PutObjectCommand({ Bucket: ARCHIVE_BUCKET, Key: `${prefix}v1.json`, Body: 'v' }));
    }

    /** The exact keys `putFiles` wrote for these recipes, in `listKeys` order. */
    function keysOf(ownerId: string, ...recipeIds: string[]): string[] {
        return recipeIds
            .flatMap((id) => [
                `media:${recipeIdPrefix(ownerId, id)}photo.jpg`,
                `archive:${recipeIdPrefix(ownerId, id)}v1.json`,
            ])
            .sort((a, b) => a.localeCompare(b));
    }

    /** Every object in both buckets, as exact keys. */
    async function listKeys(): Promise<string[]> {
        const buckets = [
            ['media', MEDIA_BUCKET],
            ['archive', ARCHIVE_BUCKET],
        ] as const;
        const keys: string[] = [];

        for (const [label, bucket] of buckets) {
            const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket }));

            keys.push(...(page.Contents ?? []).map((object) => `${label}:${object.Key ?? ''}`));
        }

        return keys.sort((a, b) => a.localeCompare(b));
    }

    async function emptyBuckets(): Promise<void> {
        for (const key of await listKeys()) {
            const [label, name] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];

            await s3.send(
                new DeleteObjectCommand({ Bucket: label === 'media' ? MEDIA_BUCKET : ARCHIVE_BUCKET, Key: name }),
            );
        }
    }

    async function insertRecipe(ownerId: string, title: string, options: RecipeOptions = {}): Promise<string> {
        const result = await db.execute<{ id: string }>(sql`
            INSERT INTO recipes
                (owner_id, title, servings, prep_time_minutes, cook_time_minutes, total_time_minutes,
                 visibility, status, author_handle)
            VALUES (${ownerId}, ${title}, 2, 5, 10, 15, ${options.visibility ?? 'private'}, 'published',
                    ${`handle of ${ownerId}`})
            RETURNING id
        `);
        const id = result.rows.at(0)?.id;

        if (id === undefined) {
            throw new Error('test setup: an insert returned no id');
        }

        await putFiles(ownerId, id);

        return id;
    }

    async function recipeExists(recipeId: string): Promise<boolean> {
        const result = await db.execute(sql`SELECT 1 FROM recipes WHERE id = ${recipeId}`);

        return result.rows.length > 0;
    }

    /** A job exactly as the route writes it for the cook, or as it writes it for a service (an empty choice). */
    async function ask(
        ownerId: string,
        by: 'user' | 'service',
        publishRecipeIds: readonly string[] = [],
    ): Promise<string> {
        const result = await db.execute<{ id: string }>(sql`
            INSERT INTO account_erasure_jobs (owner_id, publish_recipe_ids, trigger_source, actor, confirmed_at)
            VALUES (${ownerId}, ${JSON.stringify(publishRecipeIds)}::jsonb, ${by},
                    ${by === 'user' ? ownerId : 'service:reconciliation'}, now())
            RETURNING id
        `);

        return result.rows[0]?.id ?? '';
    }

    async function job(jobId: string): Promise<JobRow | undefined> {
        const result = await db.execute<JobRow>(sql`
            SELECT status, trigger_source, publish_recipe_ids FROM account_erasure_jobs WHERE id = ${jobId}
        `);

        return result.rows[0];
    }

    /** The sweeper gives up on a job, and the job really is `failed` afterwards. */
    async function abandon(jobId: string, ownerId: string = COOK): Promise<void> {
        await abandonExhaustedJob(db, {
            id: jobId,
            owner_id: ownerId,
            publish_recipe_ids: null,
            attempts: 10,
            age_seconds: 7200,
        });
        expect((await job(jobId))?.status).toBe('failed');
    }

    /** The handler has claimed the job once it counted this many attempts. */
    async function waitForAttempts(jobId: string, attempts: number): Promise<void> {
        await vi.waitFor(
            async () => {
                const rows = await db.execute<{ attempts: number }>(
                    sql`SELECT attempts FROM account_erasure_jobs WHERE id = ${jobId}`,
                );
                expect(rows.rows[0]?.attempts).toBe(attempts);
            },
            { timeout: 10_000 },
        );
    }

    const run = (ownerId: string = COOK): Promise<void> => runHandler(makeErasureEvent({ ownerId }));

    /** A run whose file step fails with the storage's own error. */
    async function runWithFailingFileStep(ownerId: string = COOK): Promise<void> {
        // Both, because a recipe's two buckets are swept at the same time: one missing bucket would still empty the
        // other, and a later run could then leave that one out and go unnoticed.
        process.env['RECIPE_MEDIA_BUCKET'] = MISSING_BUCKET;
        process.env['RECIPE_ARCHIVE_BUCKET'] = MISSING_BUCKET;
        await expect(run(ownerId)).rejects.toMatchObject({ name: 'NoSuchBucket' });
        process.env['RECIPE_MEDIA_BUCKET'] = MEDIA_BUCKET;
        process.env['RECIPE_ARCHIVE_BUCKET'] = ARCHIVE_BUCKET;
    }

    /**
     * The first deletion that failed: the cook's job deleted the rows, its file step failed, and the sweeper gave up.
     * With it, the files that must survive every later run: a kept public recipe, a donated one, and another cook's.
     */
    async function firstDeletionFails(): Promise<{ removed: string; kept: string[] }> {
        const removed = await insertRecipe(COOK, 'private');
        const publicRecipe = await insertRecipe(COOK, 'public', { visibility: 'public' });
        const donated = await insertRecipe(COOK, 'donated');
        const others = await insertRecipe(OTHER_COOK, 'another cook');
        const first = await ask(COOK, 'user', [donated]);

        await runWithFailingFileStep();
        await abandon(first);
        expect(await recipeExists(removed)).toBe(false);

        return {
            removed,
            kept: [...keysOf(COOK, publicRecipe, donated), ...keysOf(OTHER_COOK, others)].sort((a, b) =>
                a.localeCompare(b),
            ),
        };
    }

    it('AE1, AE7: the next job removes the files of the failed one, keeps every kept file, then says completed', async () => {
        const deletedPublic = await insertRecipe(COOK, 'public, deleted by the cook', { visibility: 'public' });
        await db.execute(sql`UPDATE recipes SET deleted_at = now() WHERE id = ${deletedPublic}`);

        const { removed, kept } = await firstDeletionFails();
        expect(await recipeExists(deletedPublic)).toBe(false);
        expect(await listKeys()).toEqual(
            [...keysOf(COOK, removed, deletedPublic), ...kept].sort((a, b) => a.localeCompare(b)),
        );

        const second = await ask(COOK, 'user');
        await run();

        expect((await job(second))?.status).toBe('completed');
        expect(await listKeys()).toEqual(kept);
    });

    /** A recipe's row and the rows it owns, without the two columns that removing its original may change. */
    async function contentOf(recipeId: string): Promise<unknown> {
        const result = await db.execute(sql`
            SELECT to_jsonb(r) - 'updated_at' - 'cloned_from_id' AS recipe,
                   (SELECT jsonb_agg(to_jsonb(s)) FROM recipe_steps s WHERE s.recipe_id = r.id) AS steps,
                   (SELECT jsonb_agg(to_jsonb(p)) FROM recipe_photos p WHERE p.recipe_id = r.id) AS photos
            FROM recipes r WHERE r.id = ${recipeId}
        `);

        return result.rows[0];
    }

    it('a public recipe that the cook deleted is erased with its files; what readers can still open stays', async () => {
        const deleted = await insertRecipe(COOK, 'public, deleted', { visibility: 'public' });
        const kept = await insertRecipe(COOK, 'public', { visibility: 'public' });
        const copy = await insertRecipe(OTHER_COOK, "another cook's copy");

        await s3.send(
            new PutObjectCommand({
                Bucket: MEDIA_BUCKET,
                Key: `${recipeIdPrefix(COOK, deleted)}photo2.jpg`,
                Body: 'p',
            }),
        );

        for (const [recipeId, ownerId, file] of [
            [deleted, COOK, 'photo.jpg'],
            [deleted, COOK, 'photo2.jpg'],
            [copy, OTHER_COOK, 'photo.jpg'],
        ] as const) {
            await db.execute(sql`
                INSERT INTO recipe_photos (recipe_id, s3_key, content_type)
                VALUES (${recipeId}, ${`${recipeIdPrefix(ownerId, recipeId)}${file}`}, 'image/jpeg')
            `);
        }

        for (const version of [1, 2]) {
            await db.execute(sql`
                INSERT INTO recipe_versions (recipe_id, version_number, snapshot, created_by)
                VALUES (${deleted}, ${version}, '{}'::jsonb, ${COOK})
            `);
        }

        await db.execute(
            sql`INSERT INTO recipe_steps (recipe_id, step_number, instruction) VALUES (${copy}, 1, 'Stir')`,
        );
        await db.execute(sql`UPDATE recipes SET cloned_from_id = ${deleted} WHERE id = ${copy}`);

        const collection = await db.execute<{ id: string }>(sql`
            INSERT INTO collections (owner_id, name) VALUES (${OTHER_COOK}, 'saved') RETURNING id
        `);
        const collectionId = collection.rows[0]?.id ?? '';

        await db.execute(sql`
            INSERT INTO recipe_collections (collection_id, recipe_id)
            VALUES (${collectionId}, ${deleted}), (${collectionId}, ${kept})
        `);
        await db.execute(sql`UPDATE recipes SET deleted_at = now() WHERE id = ${deleted}`);

        const copyBefore = await contentOf(copy);

        await ask(COOK, 'user');
        await run();

        const keys = await listKeys();
        const members = await db.execute(sql`
            SELECT c.id AS collection_id, m.recipe_id
            FROM collections c JOIN recipe_collections m ON m.collection_id = c.id
            WHERE c.id = ${collectionId}
        `);
        const link = await db.execute(sql`SELECT cloned_from_id FROM recipes WHERE id = ${copy}`);
        const versions = await db.execute(sql`SELECT 1 FROM recipe_versions WHERE recipe_id = ${deleted}`);
        const photos = await db.execute(sql`SELECT 1 FROM recipe_photos WHERE recipe_id = ${deleted}`);

        expect.soft(await recipeExists(deleted), 'the row').toBe(false);
        expect.soft(versions.rows, 'the versions').toEqual([]);
        expect.soft(photos.rows, 'the photo rows').toEqual([]);
        expect.soft(await recipeExists(kept), 'the public recipe that stays').toBe(true);
        expect.soft(await contentOf(copy), "the copy's content").toEqual(copyBefore);
        expect.soft(link.rows, "the copy's link").toEqual([{ cloned_from_id: null }]);
        expect
            .soft(members.rows, "the other cook's collection")
            .toEqual([{ collection_id: collectionId, recipe_id: kept }]);
        expect
            .soft(keys, 'the files of both buckets')
            .toEqual([...keysOf(COOK, kept), ...keysOf(OTHER_COOK, copy)].sort((a, b) => a.localeCompare(b)));
    });

    it('AE2: a next job that finds a recipe of its own removes the files of both', async () => {
        const { kept } = await firstDeletionFails();
        const later = await insertRecipe(COOK, 'written after the failure');

        const second = await ask(COOK, 'user');
        await run();

        expect((await job(second))?.status).toBe('completed');
        expect(await recipeExists(later)).toBe(false);
        expect(await listKeys()).toEqual(kept);
    });

    it('AE4: a later run of ONE job remembers a recipe that it deleted after its list was first saved', async () => {
        await insertRecipe(COOK, 'public', { visibility: 'public' });
        const jobId = await ask(COOK, 'user');
        const survivors = await listKeys();

        // Run 1 saves an empty list and fails at its last step.
        process.env['MEDIA_DISTRIBUTION_ID'] = 'E1234567890';
        cloudFrontSend.mockRejectedValueOnce(new Error('CloudFront unavailable'));
        await expect(run()).rejects.toThrow('CloudFront unavailable');

        const late = await insertRecipe(COOK, 'private, written between runs');
        // Run 2 deletes it and its file step fails. Run 3 finishes.
        await runWithFailingFileStep();
        await run();

        expect((await job(jobId))?.status).toBe('completed');
        expect(await recipeExists(late)).toBe(false);
        expect(await listKeys()).toEqual(survivors);
    });

    it('AE5: a next job whose file step fails does not say completed, and the one after it still removes the files', async () => {
        const { kept } = await firstDeletionFails();
        const second = await ask(COOK, 'user');

        await runWithFailingFileStep();
        expect((await job(second))?.status).toBe('running');

        await abandon(second);
        const third = await ask(COOK, 'user');
        await run();

        expect((await job(third))?.status).toBe('completed');
        expect(await listKeys()).toEqual(kept);
    });

    it('AE6: the hourly clean-up of a completed job covers the recipes of the failed one', async () => {
        const { removed, kept } = await firstDeletionFails();
        await ask(COOK, 'user');
        await run();
        await putFiles(COOK, removed);

        await runOrphanSweep();

        expect(await listKeys()).toEqual(kept);
    });

    it('completes only a job that is not failed and whose whole saved list was swept', async () => {
        const removed = await insertRecipe(COOK, 'private');
        const jobId = await ask(COOK, 'user');
        await db.execute(sql`
            UPDATE account_erasure_jobs SET removed_recipe_ids = ${JSON.stringify([removed])}::jsonb WHERE id = ${jobId}
        `);

        await expect(markErasureJobCompleted(db, jobId, [], COOK)).rejects.toMatchObject({ during: 'completion' });
        expect((await job(jobId))?.status).toBe('queued');

        await abandon(jobId);
        await expect(
            markErasureJobCompleted(db, jobId, [{ recipeId: removed, mediaKey: null }], COOK),
        ).rejects.toMatchObject({
            during: 'completion',
        });
        expect((await job(jobId))?.status).toBe('failed');

        const next = await ask(COOK, 'user');
        await markErasureJobCompleted(db, next, [{ recipeId: removed, mediaKey: null }], COOK);
        expect((await job(next))?.status).toBe('completed');
    });

    it('AE3: an old message of a failed job whose rows are gone is not counted as done', async () => {
        const { removed, kept } = await firstDeletionFails();

        await expect(run()).rejects.toMatchObject({ during: 'claim' });
        expect(await listKeys()).toEqual([...keysOf(COOK, removed), ...kept].sort((a, b) => a.localeCompare(b)));

        const second = await ask(COOK, 'user');
        await run();
        expect((await job(second))?.status).toBe('completed');
        expect(await listKeys()).toEqual(kept);
    });

    it('AE3: an old message of a failed job that deleted no row deletes none, and the next request removes all', async () => {
        const recipe = await insertRecipe(COOK, 'private');
        const first = await ask(COOK, 'user');
        await abandon(first);

        await expect(run()).rejects.toMatchObject({ during: 'claim' });
        expect(await recipeExists(recipe)).toBe(true);
        expect((await job(first))?.status).toBe('failed');

        const second = await ask(COOK, 'user');
        await run();
        expect((await job(second))?.status).toBe('completed');
        expect(await recipeExists(recipe)).toBe(false);
        expect(await listKeys()).toEqual([]);
    });

    it('AE3: an old message after completed deletes nothing and counts as done', async () => {
        const jobId = await ask(COOK, 'user');
        await run();
        expect((await job(jobId))?.status).toBe('completed');
        const later = await insertRecipe(COOK, 'private');

        await expect(run()).resolves.toBeUndefined();

        expect(await recipeExists(later)).toBe(true);
        expect(await listKeys()).toEqual(keysOf(COOK, later));
    });

    describe("the cook's last choice", () => {
        /** `true` when the recipe is stored, public and published. */
        async function isPublished(recipeId: string): Promise<boolean> {
            const result = await db.execute(sql`
                SELECT 1 FROM recipes WHERE id = ${recipeId} AND visibility = 'public' AND status = 'published'
            `);

            return result.rows.length > 0;
        }

        /** A job of the cook that fails before any row step ran. */
        async function cookJobFails(publishRecipeIds: readonly string[] = []): Promise<void> {
            await abandon(await ask(COOK, 'user', publishRecipeIds));
        }

        /** The next job of a service, run to its end. Returns the row, which names the choice that was used. */
        async function serviceRun(): Promise<JobRow | undefined> {
            const jobId = await ask(COOK, 'service');

            await run();
            const row = await job(jobId);
            expect(row).toMatchObject({ status: 'completed', trigger_source: 'service' });

            return row;
        }

        /** The statement rules a donation is checked against. */
        async function passesEveryDonationRule(recipeId: string): Promise<boolean> {
            const result = await db.execute<{ refused: boolean }>(sql`
                SELECT recipe_holds_private_food(id)
                    OR recipe_held_from_readers(recipes, ${PRIVATE_ONLY_SOURCE_KEYS_JSON}::jsonb)
                    OR recipe_needs_statement(id)
                    OR recipe_is_from_person(id) AS refused
                FROM recipes WHERE id = ${recipeId}
            `);

            return result.rows.at(0)?.refused === false;
        }

        /**
         * A cook's new request on a job that waits, as recipe-service writes it (its `replaceChoiceOnWaitingJob`; this
         * package cannot import it, and the statement itself is proven through the route there). Returns how many rows took it.
         */
        async function cookAsksAgain(publishRecipeIds: readonly string[], client: pg.ClientBase | pg.Pool = pool) {
            const result = await client.query(
                `UPDATE account_erasure_jobs
                 SET publish_recipe_ids = $1::jsonb, trigger_source = 'user', actor = $2, confirmed_at = now()
                 WHERE owner_id = $2 AND status IN ('queued', 'running') AND removed_recipe_ids IS NULL
                 RETURNING id`,
                [JSON.stringify(publishRecipeIds), COOK],
            );

            return result.rowCount;
        }

        it.each([
            ['nothing', false],
            ['another recipe', true],
        ])(
            "AE18: a cook who asks while a service's job waits, with %s chosen, gets that choice",
            async (_l, choosesY) => {
                const x = await insertRecipe(COOK, 'X');
                const y = choosesY ? await insertRecipe(COOK, 'Y') : undefined;
                await cookJobFails([x]);
                const waiting = await ask(COOK, 'service');

                expect(await cookAsksAgain(y === undefined ? [] : [y])).toBe(1);
                await run();

                expect((await job(waiting))?.status).toBe('completed');
                expect(await recipeExists(x)).toBe(false);
                expect(await listKeys()).toEqual(y === undefined ? [] : keysOf(COOK, y));
            },
        );

        it("AE18: the new choice replaces the one on the cook's own job that waits", async () => {
            const x = await insertRecipe(COOK, 'X');
            await ask(COOK, 'user', [x]);

            expect(await cookAsksAgain([])).toBe(1);
            await run();

            expect(await recipeExists(x)).toBe(false);
            expect(await listKeys()).toEqual([]);
        });

        it('a choice that is committed while the run waits for the job is the one used', async () => {
            const x = await insertRecipe(COOK, 'X');
            const y = await insertRecipe(COOK, 'Y');
            const jobId = await ask(COOK, 'user', [x]);
            await db.execute(sql`
                INSERT INTO author_handles (user_id, display_name, source_timestamp) VALUES (${COOK}, 'cook', now())
            `);
            const rowStep = await pool.connect();
            const request = await pool.connect();

            try {
                await rowStep.query('BEGIN');
                await rowStep.query('SELECT 1 FROM author_handles WHERE user_id = $1 FOR UPDATE', [COOK]);
                const handled = run();
                await waitForAttempts(jobId, 1);
                await request.query('BEGIN');
                await cookAsksAgain([y], request);
                await rowStep.query('COMMIT');
                await vi.waitFor(
                    async () => {
                        const waiting = await pool.query(
                            `SELECT 1 FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
                             WHERE NOT l.granted AND a.query LIKE '%account_erasure_jobs%'`,
                        );
                        expect(waiting.rowCount).toBeGreaterThan(0);
                    },
                    { timeout: 10_000 },
                );
                await request.query('COMMIT');
                await handled;
            } finally {
                rowStep.release();
                request.release();
            }

            expect(await isPublished(y)).toBe(true);
            expect(await recipeExists(x)).toBe(false);
        });

        it('AE19: after the row step the first choice stands, and completed still waits for the files', async () => {
            const x = await insertRecipe(COOK, 'X');
            await insertRecipe(COOK, 'Z');
            const jobId = await ask(COOK, 'user', [x]);
            await runWithFailingFileStep();

            expect(await cookAsksAgain([])).toBe(0);
            expect((await job(jobId))?.status).toBe('running');
            await run();

            expect((await job(jobId))?.status).toBe('completed');
            expect(await isPublished(x)).toBe(true);
            expect(await listKeys()).toEqual(keysOf(COOK, x));
        });

        it('AE10: a job that fails after its claim and before its row step deletes no row', async () => {
            const recipe = await insertRecipe(COOK, 'private');
            const first = await ask(COOK, 'user');
            await db.execute(sql`
                INSERT INTO author_handles (user_id, display_name, source_timestamp) VALUES (${COOK}, 'cook', now())
            `);
            let outcome: Promise<unknown> | undefined;

            await db.transaction(async (tx) => {
                await tx.execute(sql`SELECT 1 FROM author_handles WHERE user_id = ${COOK} FOR UPDATE`);
                outcome = run().catch((error: unknown) => error);
                await waitForAttempts(first, 1);
                await abandon(first);
            });
            const refused = await outcome;

            const second = await ask(COOK, 'user');
            await run();
            expect((await job(second))?.status).toBe('completed');
            expect(await recipeExists(recipe)).toBe(false);
            expect(await listKeys()).toEqual([]);
            expect(refused).toMatchObject({ during: 'rowStep' });
        });

        it('AE11: a job of a service publishes what the cook chose, and removes the rest', async () => {
            const chosen = await insertRecipe(COOK, 'X');
            const other = await insertRecipe(COOK, 'Y');
            await cookJobFails([chosen]);

            await serviceRun();

            expect(await isPublished(chosen)).toBe(true);
            expect(await recipeExists(other)).toBe(false);
            expect(await listKeys()).toEqual(keysOf(COOK, chosen));
        });

        it('AE12: asked again by hand, the new choice replaces the old one', async () => {
            const x = await insertRecipe(COOK, 'X');
            const y = await insertRecipe(COOK, 'Y');
            await cookJobFails([x]);
            await ask(COOK, 'user', [y]);
            await run();

            expect(await isPublished(y)).toBe(true);
            expect(await recipeExists(x)).toBe(false);
            expect(await listKeys()).toEqual(keysOf(COOK, y));
        });

        it('AE12: asked again by hand with nothing chosen, nothing is published', async () => {
            const x = await insertRecipe(COOK, 'X');
            await cookJobFails([x]);
            await ask(COOK, 'user');
            await run();

            expect(await recipeExists(x)).toBe(false);
            expect(await listKeys()).toEqual([]);
        });

        it('AE13: the jobs of a service are passed over, however many failed', async () => {
            const x = await insertRecipe(COOK, 'X');
            await cookJobFails([x]);
            await abandon(await ask(COOK, 'service'));

            await serviceRun();

            expect(await isPublished(x)).toBe(true);
            expect(await listKeys()).toEqual(keysOf(COOK, x));
        });

        it('AE14: a chosen recipe that the cook deleted afterwards is removed with its files', async () => {
            const x = await insertRecipe(COOK, 'X');
            await cookJobFails([x]);
            await db.execute(sql`UPDATE recipes SET deleted_at = now() WHERE id = ${x}`);

            await serviceRun();

            expect(await recipeExists(x)).toBe(false);
            expect(await listKeys()).toEqual([]);
        });

        it('AE14: a chosen recipe that now breaks a donation rule is removed with its files', async () => {
            const x = await insertRecipe(COOK, 'X');
            await cookJobFails([x]);
            const food = await db.execute<{ id: string }>(sql`
                INSERT INTO food_lookups (food_id, food_owner_id) VALUES ('01JTESTF00D000000000000001', ${COOK})
                RETURNING id
            `);
            await db.execute(sql`
                INSERT INTO ingredients (recipe_id, food_lookup_id, quantity, unit, sort_order)
                VALUES (${x}, ${food.rows[0]?.id ?? ''}, 1, 'cup', 0)
            `);

            await serviceRun();

            expect(await recipeExists(x)).toBe(false);
            expect(await listKeys()).toEqual([]);
        });

        it("AE15: another cook's choice never publishes this cook's recipe", async () => {
            const mine = await insertRecipe(COOK, 'mine');
            await abandon(await ask(OTHER_COOK, 'user', [mine]), OTHER_COOK);

            const used = await serviceRun();

            expect(used?.publish_recipe_ids).toEqual([]);
            expect(await recipeExists(mine)).toBe(false);
        });

        it.each([
            ['nothing', false],
            ['another recipe', true],
        ])('AE16: the newest request of the cook counts, here with %s chosen', async (_label, choosesY) => {
            const x = await insertRecipe(COOK, 'X');
            const y = choosesY ? await insertRecipe(COOK, 'Y') : undefined;
            await cookJobFails([x]);
            await cookJobFails(y === undefined ? [] : [y]);

            await serviceRun();

            expect(await recipeExists(x)).toBe(false);
            expect(await listKeys()).toEqual(y === undefined ? [] : keysOf(COOK, y));
        });

        it.each([
            ['another private recipe, so its list holds an id', true],
            ['no other recipe, so its list is empty', false],
        ])('AE17: a choice is carried out once: %s', async (_label, hasOther) => {
            const x = await insertRecipe(COOK, 'X');

            if (hasOther) {
                await insertRecipe(COOK, 'Z');
            }

            const first = await ask(COOK, 'user', [x]);
            // The run publishes X, saves its list and fails at its last step.
            process.env['MEDIA_DISTRIBUTION_ID'] = 'E1234567890';
            cloudFrontSend.mockRejectedValueOnce(new Error('CloudFront unavailable'));
            await expect(run()).rejects.toThrow('CloudFront unavailable');
            delete process.env['MEDIA_DISTRIBUTION_ID'];
            await abandon(first);
            expect(await isPublished(x)).toBe(true);
            await db.execute(sql`UPDATE recipes SET visibility = 'private' WHERE id = ${x}`);
            expect(await passesEveryDonationRule(x)).toBe(true);

            const used = await serviceRun();

            expect(used?.publish_recipe_ids).toEqual([]);
            expect(await recipeExists(x)).toBe(false);
            expect(await listKeys()).toEqual([]);
        });

        it('AE17: a recipe that the cook left public stays public with its files', async () => {
            const x = await insertRecipe(COOK, 'X');
            await insertRecipe(COOK, 'Z');
            const first = await ask(COOK, 'user', [x]);
            await runWithFailingFileStep();
            await abandon(first);

            await serviceRun();

            expect(await isPublished(x)).toBe(true);
            expect(await listKeys()).toEqual(keysOf(COOK, x));
        });

        it.each([
            ['the cook asks', false],
            ["the cook's second job fails too, and a service asks", true],
        ])('a choice made after an earlier row step counts: %s', async (_label, serviceAsks) => {
            const x = await insertRecipe(COOK, 'X');
            const z = await insertRecipe(COOK, 'Z');
            const first = await ask(COOK, 'user', [x]);
            await runWithFailingFileStep();
            await abandon(first);
            expect(await recipeExists(z)).toBe(false);
            const w = await insertRecipe(COOK, 'W');
            const second = await ask(COOK, 'user', [w]);

            if (serviceAsks) {
                await abandon(second);
                await ask(COOK, 'service');
            }

            await run();

            expect(await isPublished(w)).toBe(true);
            expect(await listKeys()).toEqual(keysOf(COOK, x, w));
        });
    });

    it('AE8: a second run beside the first does not say completed with the files of the first still stored', async () => {
        const removed = await insertRecipe(COOK, 'private');
        const jobId = await ask(COOK, 'user');
        await db.execute(sql`
            INSERT INTO author_handles (user_id, display_name, source_timestamp) VALUES (${COOK}, 'cook', now())
        `);
        // Run 1 has claimed the job.
        await claimErasureJob(db, COOK);
        let second: Promise<void> | undefined;

        await db.transaction(async (tx) => {
            await tx.execute(sql`SELECT 1 FROM author_handles WHERE user_id = ${COOK} FOR UPDATE`);
            second = run();
            await waitForAttempts(jobId, 2);
            // Run 1's row step commits, and run 1 never reaches its file step.
            await eraseRecipeRows(tx, COOK, []);
        });
        await second;

        expect(await recipeExists(removed)).toBe(false);
        expect((await job(jobId))?.status).toBe('completed');
        expect(await listKeys()).toEqual([]);
    });
});
