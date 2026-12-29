/**
 * Public-version writing jobs under account erasure and the test-principal purge, against a REAL Postgres as the SERVICE
 * role. Both delete the cook's jobs. The source records stay, because they hold no cook's id.
 *
 * By the time the jobs are deleted their holders are gone and their links are empty, so each job is looked for by the id
 * written down before the run.
 */
import { randomUUID } from 'node:crypto';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import pg from 'pg';

import { eraseRecipeRows, purgeTestPrincipalRows } from '../../../src/handlers/accountErasureWorker.js';
import { recipeWorkersDb } from '../roleDb.js';

const roleDb = recipeWorkersDb();
const USER_ERASED = '01JPUBLICJOBERASUREERASED0';
const USER_BYSTANDER = '01JPUBLICJOBERASUREBYSTND0';

interface Seeded {
    readonly jobs: readonly string[];
    readonly records: readonly string[];
}

describe('public-version jobs — erasure and purge (LOCAL e2e)', () => {
    let pool: pg.Pool;
    let db: NodePgDatabase<Record<string, never>>;

    beforeAll(() => {
        pool = new pg.Pool({ connectionString: roleDb.appUrl });
        db = drizzle(pool);
    });

    afterEach(async () => {
        await db.execute(sql`DELETE FROM public_version_jobs WHERE user_id IN (${USER_ERASED}, ${USER_BYSTANDER})`);
        await db.execute(sql`DELETE FROM recipe_imports WHERE user_id IN (${USER_ERASED}, ${USER_BYSTANDER})`);
        await db.execute(sql`DELETE FROM recipes WHERE owner_id IN (${USER_ERASED}, ${USER_BYSTANDER})`);
        await db.execute(sql`DELETE FROM account_erasure_jobs WHERE owner_id IN (${USER_ERASED}, ${USER_BYSTANDER})`);
    });

    afterAll(async () => {
        await pool.end();
    });

    async function idOf(query: ReturnType<typeof sql>): Promise<string> {
        const { rows } = await db.execute<{ id: string }>(query);
        const [row] = rows;

        if (row === undefined) {
            throw new Error('the insert returned no row');
        }

        return row.id;
    }

    async function sourceRecord(): Promise<{ id: string; pageKey: string }> {
        const pageKey = `https://example.org/${randomUUID()}`;
        const id = await idOf(sql`
            INSERT INTO recipe_source_records (source_key, source_class, classification, classification_inputs,
                fingerprint_format, fingerprint_key_version, step_shingles, title_shingles, title_hash, page_key)
            VALUES ('example.org', 'site', 'open', '{}', 1, 1, '{1}', '{1}', 1, ${pageKey}) RETURNING id
        `);

        return { id, pageKey };
    }

    /** One job with an import item for a holder, and one with a private recipe. */
    async function seed(userId: string): Promise<Seeded> {
        const importId = await idOf(sql`
            INSERT INTO recipe_imports (user_id, expected_total, match_mode, visibility)
            VALUES (${userId}, 1, 'review', 'private') RETURNING id
        `);

        await db.execute(sql`
            INSERT INTO recipe_import_items (import_id, ordinal, title, payload) VALUES (${importId}, 0, 'Soup', '{}')
        `);

        const recipeId = await idOf(sql`
            INSERT INTO recipes (owner_id, title, description, prep_time_minutes, cook_time_minutes, total_time_minutes,
                                 servings, visibility, source_type, status)
            VALUES (${userId}, 'Private copy', '', 1, 1, 2, 1, 'private', 'user_created', 'draft') RETURNING id
        `);
        const itemRecord = await sourceRecord();
        const recipeRecord = await sourceRecord();
        const itemJob = await idOf(sql`
            INSERT INTO public_version_jobs (source_record_id, page_key, user_id, state, path,
                import_item_import_id, import_item_ordinal)
            VALUES (${itemRecord.id}, ${itemRecord.pageKey}, ${userId}, 'pending', 'public', ${importId}, 0) RETURNING id
        `);
        const recipeJob = await idOf(sql`
            INSERT INTO public_version_jobs (source_record_id, page_key, user_id, state, path, private_recipe_id)
            VALUES (${recipeRecord.id}, ${recipeRecord.pageKey}, ${userId}, 'ready', 'later', ${recipeId}) RETURNING id
        `);

        return { jobs: [itemJob, recipeJob], records: [itemRecord.id, recipeRecord.id] };
    }

    async function left(seeded: Seeded): Promise<{ jobs: number; records: number }> {
        const { rows } = await db.execute<{ jobs: number; records: number }>(sql`
            SELECT (SELECT count(*) FROM public_version_jobs WHERE id IN ${seeded.jobs})::int AS jobs,
                   (SELECT count(*) FROM recipe_source_records WHERE id IN ${seeded.records})::int AS records
        `);

        return rows[0] ?? { jobs: -1, records: -1 };
    }

    it.each([
        ['account erasure', (userId: string) => eraseRecipeRows(db, userId, [])],
        ['the test-principal purge', (userId: string) => purgeTestPrincipalRows(db, userId)],
    ])("%s deletes the cook's jobs, keeps another cook's and every source record", async (_name, run) => {
        const erased = await seed(USER_ERASED);
        const bystander = await seed(USER_BYSTANDER);

        expect(await left(erased)).toEqual({ jobs: 2, records: 2 });

        await run(USER_ERASED);
        await run(USER_ERASED);

        expect(await left(erased)).toEqual({ jobs: 0, records: 2 });
        expect(await left(bystander)).toEqual({ jobs: 2, records: 2 });
    });
});
