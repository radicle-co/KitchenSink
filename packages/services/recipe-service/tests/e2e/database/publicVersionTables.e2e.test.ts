/**
 * `recipe_source_records` and `public_version_jobs` against a real PostgreSQL: the source records only grow, one live
 * job exists for a page, a job's links and texts follow its state and path, and a deleted holder leaves its job.
 *
 * A source record cannot be deleted, so each row here makes its own page key and ids. Each refusal row breaks one rule
 * and asserts that rule's name, or the trigger's own text.
 */
import { randomUUID } from 'node:crypto';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

import { recipeDb } from '../../support/roleDb.js';

const roleDb = recipeDb();
const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';
const NO_PRIVILEGE = '42501';
const APPEND_ONLY = 'recipe_source_records is append-only';
const USER = '01JPUBLICVERSIONTABLES0001';

const LIVE = ['pending', 'writing', 'ready'];
const NOT_LIVE = ['checkRefused', 'budgetSpent', 'failed', 'cancelled', 'published'];
const ENDED = ['budgetSpent', 'cancelled', 'published'];
const TEXTS = ['source_steps', 'facts_snapshot', 'output'];

type Columns = Record<string, unknown>;

interface SourceRecord {
    readonly id: string;
    readonly page_key: string;
}

interface Job {
    readonly id: string;
    readonly state: string;
    readonly import_item_import_id: string | null;
    readonly import_item_ordinal: number | null;
    readonly private_recipe_id: string | null;
    readonly public_writer_calls: number;
    readonly public_writer_cost_micro_usd: string;
    readonly finished_at: Date | null;
}

/** What a legal job in `state` carries beyond its state. */
const legal = (state: string): Columns => ({
    state,
    ...(state === 'checkRefused' ? { refusal: 'tooSimilar' } : {}),
    ...(ENDED.includes(state) ? { finished_at: new Date() } : {}),
});

describe('the source records and writing jobs of public versions', () => {
    let pool: pg.Pool;
    let migrator: pg.Pool;
    const recipeIds: string[] = [];

    beforeAll(() => {
        pool = new pg.Pool({ connectionString: roleDb.appUrl });
        migrator = new pg.Pool({ connectionString: roleDb.migratorUrl, max: 1 });
    });

    afterEach(async () => {
        await pool.query('DELETE FROM public_version_jobs WHERE user_id = $1', [USER]);
        await pool.query('DELETE FROM recipe_imports WHERE user_id = $1', [USER]);
        await pool.query('DELETE FROM recipes WHERE id = ANY($1::uuid[])', [recipeIds]);
        recipeIds.length = 0;
    });

    afterAll(async () => {
        await pool.end();
        await migrator.end();
    });

    async function insert<Row extends pg.QueryResultRow>(table: string, columns: Columns): Promise<Row> {
        const marks = Object.keys(columns).map((_name, index) => `$${String(index + 1)}`);
        const { rows } = await pool.query<Row>(
            `INSERT INTO ${table} (${Object.keys(columns).join(', ')}) VALUES (${marks.join(', ')}) RETURNING *`,
            Object.values(columns),
        );
        const [row] = rows;

        if (row === undefined) {
            throw new Error(`the insert into ${table} returned no row`);
        }

        return row;
    }

    const record = (extra: Columns = {}): Promise<SourceRecord> =>
        insert<SourceRecord>('recipe_source_records', {
            source_key: 'example.org',
            source_class: 'site',
            classification: 'open',
            classification_inputs: '{}',
            fingerprint_format: 1,
            fingerprint_key_version: 1,
            step_shingles: ['-9223372036854775808', '9223372036854775807'],
            title_shingles: ['1'],
            title_hash: '2',
            page_key: `https://example.org/${randomUUID()}`,
            ...extra,
        });

    /** A job on a page of its own unless `extra` names a record. */
    async function job(extra: Columns = {}, source?: SourceRecord): Promise<Job> {
        const { id, page_key: pageKey } = source ?? (await record());

        return insert<Job>('public_version_jobs', {
            source_record_id: id,
            page_key: pageKey,
            user_id: USER,
            state: 'pending',
            path: 'public',
            ...extra,
        });
    }

    async function recipe(): Promise<string> {
        const id = randomUUID();

        recipeIds.push(id);
        await pool.query(
            `INSERT INTO recipes (id, owner_id, title, description, prep_time_minutes, cook_time_minutes,
                                  total_time_minutes, servings, visibility, source_type, status)
             VALUES ($1, $2, 'Private copy', '', 1, 1, 2, 1, 'private', 'user_created', 'draft')`,
            [id, USER],
        );

        return id;
    }

    /** An item at place 0 of an import of its own. */
    async function item(): Promise<Columns> {
        const { id } = await insert<{ id: string }>('recipe_imports', {
            user_id: USER,
            expected_total: 1,
            match_mode: 'review',
            visibility: 'private',
        });

        await insert('recipe_import_items', { import_id: id, ordinal: 0, title: 'Soup', payload: '{}' });

        return { import_item_import_id: id, import_item_ordinal: 0 };
    }

    const jobOf = async (id: string): Promise<Job | undefined> =>
        (await pool.query<Job>('SELECT * FROM public_version_jobs WHERE id = $1', [id])).rows[0];

    const refusedBy = (promise: Promise<unknown>, constraint: string, code = CHECK_VIOLATION) =>
        expect(promise).rejects.toMatchObject({ code, constraint });

    const appendOnly = (promise: Promise<unknown>) =>
        expect(promise).rejects.toMatchObject({ code: CHECK_VIOLATION, message: APPEND_ONLY });

    const columnsOf = async (table: string): Promise<string[]> => {
        const { rows } = await pool.query<{ column_name: string }>(
            `SELECT column_name FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
            [table],
        );

        return rows.map((row) => row.column_name);
    };

    describe('recipe_source_records', () => {
        const changes = [
            ['an update', 'UPDATE recipe_source_records SET language = $2 WHERE id = $1', ['fr']],
            [
                'an update that changes nothing',
                'UPDATE recipe_source_records SET language = language WHERE id = $1',
                [],
            ],
            ['a delete', 'DELETE FROM recipe_source_records WHERE id = $1', []],
        ] as const;

        it.each(changes)('refuses %s by the owner, the migrator and the service role', async (_name, text, values) => {
            const { id } = await record();

            await appendOnly(roleDb.asOwner((client) => client.query(text, [id, ...values])));
            await appendOnly(migrator.query(text, [id, ...values]));
            await appendOnly(pool.query(text, [id, ...values]));
        });

        it('refuses a TRUNCATE that cascades, by the owner and the migrator, and the service role has no right to it', async () => {
            const { id } = await record();
            const truncate = 'TRUNCATE TABLE recipe_source_records CASCADE';

            await appendOnly(roleDb.asOwner((client) => client.query(truncate)));
            await appendOnly(migrator.query(truncate));
            await expect(pool.query(truncate)).rejects.toMatchObject({ code: NO_PRIVILEGE });

            const { rows } = await pool.query('SELECT 1 FROM recipe_source_records WHERE id = $1', [id]);

            expect(rows).toHaveLength(1);
        });

        it('holds these columns and no other: no cook id and no source text', async () => {
            expect(await columnsOf('recipe_source_records')).toEqual([
                'id',
                'evidence_id',
                'source_key',
                'source_class',
                'classification',
                'classification_inputs',
                'fingerprint_format',
                'fingerprint_key_version',
                'step_shingles',
                'title_shingles',
                'title_hash',
                'page_key',
                'published_on',
                'language',
                'recorded_at',
            ]);
        });

        it.each(['en', 'fil', null])('takes the language %j', async (language) => {
            await expect(record({ language })).resolves.toMatchObject({ language });
        });

        it.each(['EN', 'e', 'en-US', 'en\n'])('refuses the language %j', async (language) => {
            await refusedBy(record({ language }), 'recipe_source_records_language_check');
        });

        it.each([
            ['source_class', 'blog', 'recipe_source_records_source_class_check'],
            ['classification', 'unknown', 'recipe_source_records_classification_check'],
        ])('refuses the %s %s', async (column, value, constraint) => {
            await refusedBy(record({ [column]: value }), constraint);
        });

        it.each([
            ['site', 'open'],
            ['aggregator', 'thirdParty'],
            ['paid_site', 'paid'],
        ])('takes the class %s with the classification %s', async (sourceClass, classification) => {
            await expect(record({ source_class: sourceClass, classification })).resolves.toMatchObject({
                source_class: sourceClass,
                classification,
            });
        });
    });

    describe('one live job for a page', () => {
        it.each(LIVE.flatMap((first) => LIVE.map((second) => [first, second] as const)))(
            'refuses, beside a %s job, a second one that is %s',
            async (first, second) => {
                const source = await record();

                await job(legal(first), source);
                await refusedBy(job(legal(second), source), 'public_version_jobs_live_page_idx', UNIQUE_VIOLATION);
            },
        );

        it.each(NOT_LIVE)('takes a pending job beside a %s one', async (first) => {
            const source = await record();

            await job(legal(first), source);
            await expect(job({}, source)).resolves.toMatchObject({ state: 'pending' });
        });

        it('refuses to move a failed job back to pending while the page is taken', async () => {
            const source = await record();
            const failed = await job(legal('failed'), source);

            await job({}, source);
            await refusedBy(
                pool.query(`UPDATE public_version_jobs SET state = 'pending' WHERE id = $1`, [failed.id]),
                'public_version_jobs_live_page_idx',
                UNIQUE_VIOLATION,
            );
        });
    });

    describe('what a job may hold', () => {
        it('starts with nothing counted and no end time, and the service role can move it', async () => {
            const created = await job();

            expect(created).toMatchObject({
                public_writer_calls: 0,
                public_writer_cost_micro_usd: '0',
                finished_at: null,
            });
            await expect(
                pool.query(`UPDATE public_version_jobs SET state = 'writing' WHERE id = $1`, [created.id]),
            ).resolves.toMatchObject({ rowCount: 1 });
        });

        it.each([
            ['the state done', { state: 'done' }, 'public_version_jobs_state_check'],
            ['the path other', { path: 'other' }, 'public_version_jobs_path_check'],
            ['the refusal other', { state: 'checkRefused', refusal: 'other' }, 'public_version_jobs_refusal_check'],
            [
                'checkRefused with no refusal',
                { state: 'checkRefused' },
                'public_version_jobs_refusal_iff_check_refused',
            ],
            [
                'a refusal on a ready job',
                { state: 'ready', refusal: 'tooSimilar' },
                'public_version_jobs_refusal_iff_check_refused',
            ],
            ['a digest of 63 digits', { private_digest: 'a'.repeat(63) }, 'public_version_jobs_private_digest_check'],
            ['an upper-case digest', { private_digest: 'A'.repeat(64) }, 'public_version_jobs_private_digest_check'],
        ])('refuses %s', async (_name, extra, constraint) => {
            await refusedBy(job(extra), constraint);
        });

        it.each(['factMissing', 'factAdded', 'tooSimilar', 'unreadable'])('takes the refusal %s', async (refusal) => {
            await expect(job({ state: 'checkRefused', refusal })).resolves.toMatchObject({ state: 'checkRefused' });
        });

        it('takes a digest of 64 lower-case hex digits', async () => {
            await expect(job({ private_digest: '0f'.repeat(32) })).resolves.toMatchObject({ state: 'pending' });
        });

        it('takes a both job with its import item and its private copy', async () => {
            const links = { ...(await item()), private_recipe_id: await recipe() };

            await expect(job({ path: 'both', ...links })).resolves.toMatchObject(links);
        });

        it('refuses a public job with a private recipe', async () => {
            await refusedBy(job({ private_recipe_id: await recipe() }), 'public_version_jobs_public_no_private_recipe');
        });

        it('refuses a later job with an import item', async () => {
            await refusedBy(job({ path: 'later', ...(await item()) }), 'public_version_jobs_later_no_item');
        });

        it.each(['import_item_import_id', 'import_item_ordinal'])(
            'refuses an item link of %s alone',
            async (column) => {
                await refusedBy(job({ [column]: (await item())[column] }), 'public_version_jobs_item_pair');
            },
        );

        it.each(ENDED)('refuses a %s job with no end time', async (state) => {
            await refusedBy(job({ state }), 'public_version_jobs_ended_keeps_no_text');
        });

        it.each(ENDED.flatMap((state) => TEXTS.map((column) => [state, column] as const)))(
            'refuses a %s job that keeps %s',
            async (state, column) => {
                await refusedBy(job({ ...legal(state), [column]: '{}' }), 'public_version_jobs_ended_keeps_no_text');
            },
        );

        it.each(ENDED)('takes a %s job with an end time and no text', async (state) => {
            await expect(job(legal(state))).resolves.toMatchObject({ state });
        });

        it.each(LIVE)('refuses a %s job with an end time', async (state) => {
            await refusedBy(job({ state, finished_at: new Date() }), 'public_version_jobs_live_has_no_end');
        });

        it.each(['failed', 'checkRefused'])('takes a %s job that keeps its text and has an end time', async (state) => {
            const kept = { ...legal(state), finished_at: new Date(), source_steps: '[]' };

            await expect(job(kept)).resolves.toMatchObject({ state });
        });
    });

    describe('the links of a job', () => {
        it('refuses a page key that is not the page key of its record', async () => {
            const source = await record();

            await refusedBy(
                job({}, { id: source.id, page_key: `${source.page_key}/` }),
                'public_version_jobs_source_record_fkey',
                FOREIGN_KEY_VIOLATION,
            );
        });

        it('keeps the job when its import is deleted, with both halves of the link empty', async () => {
            const link = await item();
            const { id } = await job(link);

            await pool.query('DELETE FROM recipe_imports WHERE id = $1', [link.import_item_import_id]);

            expect(await jobOf(id)).toMatchObject({ import_item_import_id: null, import_item_ordinal: null });
        });

        it('keeps the job when its private recipe leaves the database, with no recipe', async () => {
            const privateRecipe = await recipe();
            const { id } = await job({ path: 'later', private_recipe_id: privateRecipe });

            await pool.query('DELETE FROM recipes WHERE id = $1', [privateRecipe]);

            expect(await jobOf(id)).toMatchObject({ private_recipe_id: null });
        });

        it('still names a private recipe that was deleted in the app', async () => {
            const privateRecipe = await recipe();
            const { id } = await job({ path: 'later', private_recipe_id: privateRecipe });

            await pool.query('UPDATE recipes SET deleted_at = now() WHERE id = $1', [privateRecipe]);

            expect(await jobOf(id)).toMatchObject({ private_recipe_id: privateRecipe });
        });
    });

    it('holds these job columns and no attempt count', async () => {
        expect(await columnsOf('public_version_jobs')).toEqual([
            'id',
            'source_record_id',
            'page_key',
            'user_id',
            'import_item_import_id',
            'import_item_ordinal',
            'private_recipe_id',
            'private_digest',
            'state',
            'path',
            'refusal',
            'public_writer_calls',
            'public_writer_cost_micro_usd',
            'engine_version',
            'facts_snapshot',
            'source_steps',
            'output',
            'created_at',
            'claimed_at',
            'state_changed_at',
            'finished_at',
        ]);
    });

    it('indexes the two tables as the data model says', async () => {
        const { rows } = await pool.query<{ indexdef: string }>(
            `SELECT indexdef FROM pg_indexes
              WHERE schemaname = 'public' AND tablename IN ('recipe_source_records', 'public_version_jobs')
              ORDER BY indexname COLLATE "C"`,
        );
        const jobs = 'ON public.public_version_jobs USING btree';
        const records = 'ON public.recipe_source_records USING btree';

        expect(rows.map((row) => row.indexdef)).toEqual([
            `CREATE INDEX public_version_jobs_finished_idx ${jobs} (finished_at) WHERE (finished_at IS NOT NULL)`,
            `CREATE INDEX public_version_jobs_item_idx ${jobs} (import_item_import_id, import_item_ordinal, created_at DESC)`,
            `CREATE UNIQUE INDEX public_version_jobs_live_page_idx ${jobs} (page_key) WHERE (state = ANY (ARRAY['pending'::text, 'writing'::text, 'ready'::text]))`,
            `CREATE UNIQUE INDEX public_version_jobs_pkey ${jobs} (id)`,
            `CREATE INDEX public_version_jobs_private_recipe_idx ${jobs} (private_recipe_id, created_at DESC)`,
            `CREATE INDEX public_version_jobs_user_created_idx ${jobs} (user_id, created_at)`,
            `CREATE INDEX recipe_source_records_evidence_id_idx ${records} (evidence_id)`,
            `CREATE UNIQUE INDEX recipe_source_records_id_page_key ${records} (id, page_key)`,
            `CREATE INDEX recipe_source_records_page_key_idx ${records} (page_key)`,
            `CREATE UNIQUE INDEX recipe_source_records_pkey ${records} (id)`,
        ]);
    });
});
