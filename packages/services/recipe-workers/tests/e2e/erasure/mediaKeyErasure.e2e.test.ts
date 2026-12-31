/**
 * The two key forms of stored objects, through the REAL worker and sweeper handlers on the real schema (as
 * `recipe_app`, ADR-0039) and real S3 (LocalStack). Every case puts objects of BOTH forms by hand in both buckets and
 * compares exact keys. Writers still use the owner-id form, so nothing else would make an object of the media-key form.
 */
import { readFile } from 'node:fs/promises';

import type * as S3Module from '@aws-sdk/client-s3';
import {
    CreateBucketCommand,
    DeleteObjectCommand,
    ListObjectsV2Command,
    PutObjectCommand,
    S3Client,
} from '@aws-sdk/client-s3';
import {
    parseMediaKey,
    recipeIdPrefix,
    recipeMediaPrefix,
    recipePhotoLargeKey,
    recipePhotoThumbnailKey,
} from '@kitchensink/recipe-core';
import type { SQSEvent } from 'aws-lambda';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { dbHolder, cloudFrontSend } = vi.hoisted(() => ({
    dbHolder: { db: undefined as NodePgDatabase | undefined },
    cloudFrontSend: vi.fn(),
}));

vi.mock('../../../src/common/db.js', async () => (await import('./erasureHarness.js')).holderDbModule(dbHolder));

vi.mock('@aws-sdk/client-cloudfront', async () =>
    (await import('./erasureHarness.js')).cloudFrontModule(cloudFrontSend),
);

vi.mock('@aws-sdk/client-s3', async (importOriginal) =>
    (await import('./erasureHarness.js')).localStackS3Module(await importOriginal<typeof S3Module>()),
);

import { handler } from '../../../src/handlers/accountErasureWorker.js';
import {
    handler as orphanSweepHandler,
    readRecentlyCompletedOwners,
} from '../../../src/handlers/erasureOrphanSweeper.js';
import { makeErasureEvent, makeTestPrincipalResetEvent } from '../../../src/handlers/__fixtures__/messages.js';
import { recipeWorkersDb } from '../roleDb.js';

const roleDb = recipeWorkersDb();
const COOK = '01JTESTMED1AKEYC00K0000000';
const OTHER_COOK = '01JTESTMED1AKEYC00K0000001';
const RUN_ID = String(Date.now());
const MEDIA_BUCKET = `recipe-workers-keys-media-${RUN_ID}`;
const ARCHIVE_BUCKET = `recipe-workers-keys-archive-${RUN_ID}`;
const ADR = new URL(
    '../../../../../../docs/architecture/decisions/0064-media-delivery-base-stage-cloudfront-oac-plain-urls.md',
    import.meta.url,
);

const runHandler = handler as unknown as (event: SQSEvent) => Promise<void>;

/** A recipe the test made, with the keys the database gave it. */
interface SeededRecipe {
    readonly id: string;
    readonly ownerId: string;
    readonly mediaKey: string;
    readonly ownerKey: string;
}

/** What a job row holds that these cases read. */
type JobRow = {
    readonly status: string;
    readonly removed_recipe_ids: string[] | null;
    readonly removed_media_keys: Record<string, string | null> | null;
};

describe('both key forms — the real erasure handlers on the real schema', () => {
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
        process.env['MEDIA_DISTRIBUTION_ID'] = 'E1234567890';

        for (const key of await listKeys()) {
            const at = key.indexOf(':');
            const bucket = key.slice(0, at) === 'media' ? MEDIA_BUCKET : ARCHIVE_BUCKET;

            await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key.slice(at + 1) }));
        }
    });

    afterAll(async () => {
        delete process.env['RECIPE_MEDIA_BUCKET'];
        delete process.env['RECIPE_ARCHIVE_BUCKET'];
        delete process.env['MEDIA_DISTRIBUTION_ID'];
        await roleDb.truncate();
        s3.destroy();
        dbHolder.db = undefined;
        await pool.end();
    });

    /** Every object in both buckets, as exact keys. */
    async function listKeys(): Promise<string[]> {
        const keys: string[] = [];

        for (const [label, bucket] of [
            ['media', MEDIA_BUCKET],
            ['archive', ARCHIVE_BUCKET],
        ] as const) {
            const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket }));

            keys.push(...(page.Contents ?? []).map((object) => `${label}:${object.Key ?? ''}`));
        }

        return keys.sort((a, b) => a.localeCompare(b));
    }

    const oldPrefix = (recipe: SeededRecipe): string => recipeIdPrefix(recipe.ownerId, recipe.id);
    const newPrefix = (recipe: SeededRecipe): string =>
        recipeMediaPrefix({ ownerKey: parseMediaKey(recipe.ownerKey), recipeKey: parseMediaKey(recipe.mediaKey) });

    /** The keys of one file in each bucket under each prefix, in `listKeys` order. */
    const keysUnder = (...prefixes: string[]): string[] =>
        prefixes
            .flatMap((prefix) => [`media:${prefix}photo.jpg`, `archive:${prefix}v1.json`])
            .sort((a, b) => a.localeCompare(b));

    const bothForms = (...recipes: SeededRecipe[]): string[] =>
        keysUnder(...recipes.flatMap((recipe) => [oldPrefix(recipe), newPrefix(recipe)]));

    async function put(keys: readonly string[]): Promise<void> {
        for (const key of keys) {
            const at = key.indexOf(':');
            const Bucket = key.slice(0, at) === 'media' ? MEDIA_BUCKET : ARCHIVE_BUCKET;

            await s3.send(new PutObjectCommand({ Bucket, Key: key.slice(at + 1), Body: 'x' }));
        }
    }

    async function insertRecipe(ownerId: string, visibility: 'public' | 'private' = 'private'): Promise<SeededRecipe> {
        const recipe = await db.execute<{ id: string; media_key: string }>(sql`
            INSERT INTO recipes
                (owner_id, title, servings, prep_time_minutes, cook_time_minutes, total_time_minutes,
                 visibility, status, author_handle)
            VALUES (${ownerId}, 'r', 2, 5, 10, 15, ${visibility}, 'published', ${`handle of ${ownerId}`})
            RETURNING id, media_key
        `);
        const cook = await db.execute<{ media_key: string }>(
            sql`SELECT media_key FROM owner_media_keys WHERE owner_id = ${ownerId}`,
        );
        const row = recipe.rows.at(0);
        const owner = cook.rows.at(0);

        if (!row || !owner) {
            throw new Error('test setup: a recipe or its keys are missing');
        }

        return { id: row.id, ownerId, mediaKey: row.media_key, ownerKey: owner.media_key };
    }

    /** A job row written directly, as an earlier run could have left it. */
    async function insertJob(
        ownerId: string,
        status: 'queued' | 'completed' | 'failed',
        ids: readonly string[] | null = null,
        keys: Readonly<Record<string, string | null>> | null = null,
    ): Promise<string> {
        const result = await db.execute<{ id: string }>(sql`
            INSERT INTO account_erasure_jobs
                (owner_id, status, removed_recipe_ids, removed_media_keys, publish_recipe_ids, trigger_source, actor,
                 confirmed_at)
            VALUES (${ownerId}, ${status}, ${ids === null ? null : JSON.stringify(ids)}::jsonb,
                    ${keys === null ? null : JSON.stringify(keys)}::jsonb, '[]'::jsonb, 'user', ${ownerId}, now())
            RETURNING id
        `);

        return result.rows[0]?.id ?? '';
    }

    /**
     * The row step of the worker that recorded no keys, in its own SQL: it deletes the rows and adds their ids to the
     * active job.
     */
    async function oldWorkerDeletes(...recipes: SeededRecipe[]): Promise<void> {
        for (const { id, ownerId } of recipes) {
            await db.execute(sql`DELETE FROM recipes WHERE id = ${id}`);
            await db.execute(sql`
                UPDATE account_erasure_jobs
                SET removed_recipe_ids = COALESCE(removed_recipe_ids, '[]'::jsonb) || ${JSON.stringify([id])}::jsonb,
                    updated_at = now()
                WHERE owner_id = ${ownerId} AND status IN ('queued', 'running')
            `);
        }
    }

    async function job(jobId: string): Promise<JobRow | undefined> {
        const result = await db.execute<JobRow>(sql`
            SELECT status, removed_recipe_ids, removed_media_keys FROM account_erasure_jobs WHERE id = ${jobId}
        `);

        return result.rows[0];
    }

    const erase = (ownerId: string = COOK): Promise<void> => runHandler(makeErasureEvent({ ownerId }));

    /** The paths of every purge requested so far. */
    const purged = (): string[] =>
        cloudFrontSend.mock.calls.flatMap(
            (call) =>
                (call[0] as { input: { InvalidationBatch: { Paths: { Items: string[] } } } }).input.InvalidationBatch
                    .Paths.Items,
        );

    const pathsOf = (recipe: SeededRecipe): string[] => [
        `/recipes/${recipe.ownerId}/*`,
        `/recipes/${recipe.ownerKey}/*`,
    ];

    /** A cook with a private and a public recipe, and another cook, each with objects in both forms. */
    async function estate() {
        const removed = await insertRecipe(COOK);
        const kept = await insertRecipe(COOK, 'public');
        const others = await insertRecipe(OTHER_COOK);

        await put(bothForms(removed, kept, others));

        return { removed, kept, others };
    }

    it('erasure removes all three files of a removed recipe’s photo, and keeps a kept photo’s copies', async () => {
        const { removed, kept, others } = await estate();

        const photoOf = (recipe: SeededRecipe): string[] => {
            const original = `${oldPrefix(recipe)}photos/p`;

            return [original, recipePhotoThumbnailKey(original), recipePhotoLargeKey(original)].map(
                (key) => `media:${key}`,
            );
        };

        await put([...photoOf(removed), ...photoOf(kept)]);
        await insertJob(COOK, 'queued');

        await erase();

        expect(await listKeys()).toEqual(
            [...bothForms(kept, others), ...photoOf(kept)].sort((a, b) => a.localeCompare(b)),
        );
    });

    it('erasure removes both forms of a removed recipe and keeps every other file', async () => {
        const { removed, kept, others } = await estate();
        const jobId = await insertJob(COOK, 'queued');

        await erase();

        expect(await listKeys()).toEqual(bothForms(kept, others));
        expect(await job(jobId)).toEqual({
            status: 'completed',
            removed_recipe_ids: [removed.id],
            removed_media_keys: { [removed.id]: removed.mediaKey },
        });
        expect(purged()).toEqual(pathsOf(removed));
    });

    it('the orphan sweeper removes a file of either form that lands after completed', async () => {
        const { removed, kept, others } = await estate();
        await insertJob(COOK, 'queued');
        await erase();
        cloudFrontSend.mockClear();
        await put(bothForms(removed));

        await orphanSweepHandler();

        expect(await listKeys()).toEqual(bothForms(kept, others));
        expect(purged()).toEqual(pathsOf(removed));
    });

    it('the test reset removes both forms of the principal’s whole estate and keeps the key row', async () => {
        const { removed, others } = await estate();
        await db.execute(sql`INSERT INTO test_principals (user_id) VALUES (${COOK}) ON CONFLICT DO NOTHING`);
        await db.execute(sql`INSERT INTO test_reset_jobs (user_id) VALUES (${COOK})`);

        await runHandler(makeTestPrincipalResetEvent({ ownerId: COOK }));

        expect(await listKeys()).toEqual(bothForms(others));
        expect(purged()).toEqual(pathsOf(removed));
        const cook = await db.execute(sql`SELECT media_key FROM owner_media_keys WHERE owner_id = ${COOK}`);
        expect(cook.rows).toEqual([{ media_key: removed.ownerKey }]);
    });

    it('a job that the worker without keys wrote loses its old-form files and completes', async () => {
        const removed = await insertRecipe(COOK);
        const jobId = await insertJob(COOK, 'queued');
        await oldWorkerDeletes(removed);
        await put(keysUnder(oldPrefix(removed)));

        await erase();

        expect(await listKeys()).toEqual([]);
        expect((await job(jobId))?.status).toBe('completed');
    });

    it('records null for what the old worker deleted and the key for what it deletes itself', async () => {
        const earlier = await insertRecipe(COOK);
        const jobId = await insertJob(COOK, 'queued');
        await oldWorkerDeletes(earlier);
        const later = await insertRecipe(COOK);
        await put([...keysUnder(oldPrefix(earlier)), ...bothForms(later)]);

        await erase();

        expect(await listKeys()).toEqual([]);
        expect(await job(jobId)).toMatchObject({
            status: 'completed',
            removed_media_keys: { [earlier.id]: null, [later.id]: later.mediaKey },
        });
    });

    it('covers the recipes of an older failed job without keys, in the run and in the later sweep', async () => {
        const earlier = await insertRecipe(COOK);
        await db.execute(sql`DELETE FROM recipes WHERE id = ${earlier.id}`);
        await insertJob(COOK, 'failed', [earlier.id]);
        const later = await insertRecipe(COOK);
        const jobId = await insertJob(COOK, 'queued');
        await put([...keysUnder(oldPrefix(earlier)), ...bothForms(later)]);

        await erase();

        expect(await listKeys()).toEqual([]);
        expect((await job(jobId))?.status).toBe('completed');

        await put([...keysUnder(oldPrefix(earlier)), ...bothForms(later)]);
        await orphanSweepHandler();

        expect(await listKeys()).toEqual([]);
    });

    it('takes a key from any job when the completed one has no entry, in the worker and the sweeper', async () => {
        const removed = await insertRecipe(COOK);
        await db.execute(sql`DELETE FROM recipes WHERE id = ${removed.id}`);
        await insertJob(COOK, 'completed', [removed.id], {});
        await insertJob(COOK, 'queued', [removed.id], { [removed.id]: removed.mediaKey });
        await put(bothForms(removed));

        await erase();

        expect(await listKeys()).toEqual([]);

        await put(bothForms(removed));
        await orphanSweepHandler();

        expect(await listKeys()).toEqual([]);
    });

    it('gives a cook with two completed jobs to the sweep once', async () => {
        await insertJob(COOK, 'completed', [], {});
        await insertJob(COOK, 'completed', [], {});

        expect(await readRecentlyCompletedOwners(db)).toEqual([COOK]);
    });

    it('refuses a removed id with no entry, and completes after the repair of ADR-0064 as written', async () => {
        const keyed = await insertRecipe(COOK);
        const bare = await insertRecipe(COOK);
        await db.execute(sql`DELETE FROM recipes WHERE owner_id = ${COOK}`);
        const jobId = await insertJob(COOK, 'queued', [keyed.id, bare.id], { [keyed.id]: keyed.mediaKey });
        const untouched = { [bare.id]: bare.mediaKey };
        const otherJob = await insertJob(OTHER_COOK, 'queued', [bare.id, keyed.id], untouched);
        const files = [...bothForms(keyed), ...keysUnder(oldPrefix(bare))].sort((a, b) => a.localeCompare(b));
        await put(files);

        await expect(erase()).rejects.toThrow(bare.id);

        expect(await listKeys()).toEqual(files);
        expect((await job(jobId))?.status).toBe('running');

        const repair = [...(await readFile(ADR, 'utf8')).matchAll(/```sql\n([\s\S]*?)```/g)]
            .map((match) => match.at(1) ?? '')
            .find((block) => block.includes('removed_media_keys'));
        await pool.query(repair ?? '', [COOK]);
        await erase();

        expect(await job(jobId)).toMatchObject({
            status: 'completed',
            removed_media_keys: { [keyed.id]: keyed.mediaKey, [bare.id]: null },
        });
        expect(await listKeys()).toEqual([]);
        expect((await job(otherJob))?.removed_media_keys).toEqual(untouched);
    });

    it.each([
        ['blank', ''],
        ['of version 7', '018f4d2a-7c3b-7e1d-9a2f-6b5c4d3e2f1a'],
    ])('refuses a stored key that is %s, deleting nothing', async (_name, value) => {
        const removed = await insertRecipe(COOK);
        await db.execute(sql`DELETE FROM recipes WHERE id = ${removed.id}`);
        const jobId = await insertJob(COOK, 'queued', [removed.id], { [removed.id]: value });
        await put(bothForms(removed));

        await expect(erase()).rejects.toThrow(removed.id);

        expect(await listKeys()).toEqual(bothForms(removed));
        expect((await job(jobId))?.status).toBe('running');
    });

    it('refuses a keyed recipe whose cook has no key row, deleting nothing', async () => {
        // A recipe with a null entry comes first in the list: it could be swept, so its file shows that the refusal
        // came before any storage call.
        const bare = await insertRecipe(COOK);
        await db.execute(sql`DELETE FROM recipes WHERE id = ${bare.id}`);
        const jobId = await insertJob(COOK, 'queued', [bare.id], { [bare.id]: null });
        const removed = await insertRecipe(COOK);
        const files = [...bothForms(removed), ...keysUnder(oldPrefix(bare))].sort((a, b) => a.localeCompare(b));
        await put(files);
        await db.execute(sql`DELETE FROM owner_media_keys WHERE owner_id = ${COOK}`);

        await expect(erase()).rejects.toThrow(`the cook's media key is missing, recipe ${removed.id}`);

        expect(await listKeys()).toEqual(files);
        expect((await job(jobId))?.status).toBe('running');
    });

    it('completes for a cook who never had a recipe', async () => {
        const jobId = await insertJob(COOK, 'queued');

        await erase();

        expect((await job(jobId))?.status).toBe('completed');
        expect(purged()).toEqual([`/recipes/${COOK}/*`]);
    });
});
