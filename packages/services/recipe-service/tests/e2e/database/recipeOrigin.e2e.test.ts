/**
 * `recipes.origin` on the FULL schema (migration 0103, ADR-0104 Decision 2), asserted against a real PostgreSQL: the sync trigger
 * from both writer generations, the CHECKs that hold the two sides together, the correction table's pair, the constraint trigger
 * that demands evidence, and the catalog proof that each moved function reads `origin`.
 *
 * Expected values are the plan's KTD1 and KTD2 tables written out by hand, never read from the code under test.
 */
import { afterEach, beforeAll, afterAll, describe, expect, it } from 'vitest';
import pg from 'pg';

import { insertSourceRecord } from '../../support/insertSourceRecord.js';
import { recipeDb } from '../../support/roleDb.js';

const roleDb = recipeDb();
const OWNER_ID = '01JU7ORIGIN00000000000OWNER';
const ID_PREFIX = '66666666-6666-4666-8666-';
const CHECK_VIOLATION = '23514';
/** SQLSTATE 20000 (`case_not_found`) raised inside `recipe_origin_of`: `where` names the function, so `recipe_origin_triple`'s own refusal cannot pass for it. */
const REFUSED_BY_ORIGIN_OF = { code: '20000', where: expect.stringContaining('recipe_origin_of') as unknown };

/** The parameter list `$from, $from+1, ...` for `count` parameters. */
function placeholders(count: number, from: number): string {
    return Array.from({ length: count }, (_value, index) => `$${String(index + from)}`).join(', ');
}

/** KTD1's inverse: what each origin is stored as. */
const INVERSE: readonly (readonly [origin: string, type: string, kind: string | null, stmt: string | null])[] = [
    ['unstated', 'user_created', null, null],
    ['own', 'user_created', null, 'authored'],
    ['person', 'user_created', null, 'fromPerson'],
    ['publicDomain', 'imported_public', null, null],
    ['webPage', 'imported_public', 'public_web', 'source'],
    ['book', 'imported_physical', 'book', 'source'],
    ['paidSite', 'imported_paid', 'paid_site', 'source'],
    ['commiseWritten', 'commise_written', null, null],
];

const id = (n: number): string => `${ID_PREFIX}${String(n).padStart(12, '0')}`;

interface Columns {
    origin?: string;
    type?: string;
    kind?: string | null;
    stmt?: string | null;
    clonedFromId?: string;
}

describe('recipes.origin on the full schema (migration 0103)', () => {
    let pool: pg.Pool;

    beforeAll(() => {
        pool = new pg.Pool({ connectionString: roleDb.appUrl });
    });

    afterEach(async () => {
        await roleDb.asOwner(async (client) => {
            await client.query(`DELETE FROM recipes WHERE id::text LIKE $1`, [`${ID_PREFIX}%`]);
        });
    });

    afterAll(async () => {
        await pool.end();
    });

    /** The evidence row a stated kind needs at COMMIT (the deferred backstop of migration 0086). */
    async function evidenceFor(client: pg.PoolClient, recipeId: string, kind: string): Promise<void> {
        await client.query(
            kind === 'public_web'
                ? `INSERT INTO recipe_source_evidence (recipe_id, capture, source_kind, source_url, source_key, source_domain)
                   VALUES ($1, 'editorLink', 'public_web', 'https://example.com/r', 'example.com/r', 'example.com')`
                : `INSERT INTO recipe_source_evidence (recipe_id, capture, source_kind, citation)
                   VALUES ($1, 'editorCitation', $2, 'A cited source')`,
            kind === 'public_web' ? [recipeId] : [recipeId, kind],
        );
    }

    /**
     * Inserts a recipe naming only the columns given: the way each writer generation writes. A web page carries its link, as the
     * service writes it today, and a stated kind gets its evidence in the same transaction.
     */
    async function insert(recipeId: string, columns: Columns, extra = ''): Promise<void> {
        const names = [
            'id',
            'owner_id',
            'title',
            'description',
            'prep_time_minutes',
            'cook_time_minutes',
            'total_time_minutes',
            'servings',
            'visibility',
            'status',
        ];
        const values: unknown[] = [recipeId, OWNER_ID, 'Origin suite', '', 1, 1, 2, 4, 'private', 'draft'];
        const named: [string, unknown][] = [];

        if (columns.origin !== undefined) {
            named.push(['origin', columns.origin]);
        }

        if (columns.type !== undefined) {
            named.push(['source_type', columns.type]);
        }

        if (columns.kind !== undefined) {
            named.push(['source_kind', columns.kind]);
        }

        if (columns.stmt !== undefined) {
            named.push(['statement_kind', columns.stmt]);
        }

        if (columns.clonedFromId !== undefined) {
            named.push(['cloned_from_id', columns.clonedFromId]);
        }

        const web = columns.kind === 'public_web' || columns.origin === 'webPage';

        if (web) {
            named.push(['source_url', 'https://example.com/r']);
        }

        // A public version names its source record, holds its page and carries its credit (migration 0112).
        if (columns.origin === 'commiseWritten') {
            const record = await insertSourceRecord(pool);
            named.push(
                ['source_record_id', record.id],
                ['source_page_key', record.page_key],
                ['public_credit', 'free'],
            );
        }

        for (const [name, value] of named) {
            names.push(name);
            values.push(value);
        }

        const client = await pool.connect();

        try {
            await client.query('BEGIN');
            await client.query(
                `INSERT INTO recipes (${names.join(', ')}) VALUES (${placeholders(values.length, 1)}) ${extra}`,
                values,
            );

            const stated = columns.kind ?? INVERSE.find(([origin]) => origin === columns.origin)?.[2] ?? null;

            if (stated !== null) {
                await evidenceFor(client, recipeId, stated);
            }

            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    async function read(recipeId: string): Promise<[string, string, string | null, string | null]> {
        const { rows } = await pool.query<{
            origin: string;
            source_type: string;
            source_kind: string | null;
            statement_kind: string | null;
        }>(`SELECT origin, source_type, source_kind, statement_kind FROM recipes WHERE id = $1`, [recipeId]);
        const row = rows.at(0);

        if (row === undefined) {
            throw new Error('recipe not found');
        }

        return [row.origin, row.source_type, row.source_kind, row.statement_kind];
    }

    describe('AE16: one row per origin gives exactly KTD1 inverse triple', () => {
        it.each(INVERSE.map((row, n) => [...row, n] as const))('%s', async (origin, type, kind, stmt, n) => {
            await insert(id(n + 1), { origin });

            expect(await read(id(n + 1))).toEqual([origin, type, kind, stmt]);
        });

        it('an UPDATE that writes the unchanged origin leaves the triple alone', async () => {
            await insert(id(20), { origin: 'own' });
            await pool.query(`UPDATE recipes SET origin = 'own', title = 'Renamed' WHERE id = $1`, [id(20)]);

            expect(await read(id(20))).toEqual(['own', 'user_created', null, 'authored']);
        });
    });

    describe('AE3: KTD2 table, INSERT, from both writer generations', () => {
        it('both sides at their defaults: unstated', async () => {
            await insert(id(30), {});

            expect(await read(id(30))).toEqual(['unstated', 'user_created', null, null]);
        });

        it('previous release (triple only): origin is derived', async () => {
            await insert(id(31), { type: 'imported_public', kind: null, stmt: null });

            expect((await read(id(31)))[0]).toBe('publicDomain');
        });

        it('new release (origin only, the triple at its default): the triple is derived, a non-default origin wins', async () => {
            await insert(id(32), { origin: 'person' });

            expect(await read(id(32))).toEqual(['person', 'user_created', null, 'fromPerson']);
        });

        it('both non-default and agreeing: accepted', async () => {
            await insert(id(33), { origin: 'own', type: 'user_created', stmt: 'authored' });

            expect((await read(id(33)))[0]).toBe('own');
        });

        it('both non-default and disagreeing: refused, and neither side wins (AE4)', async () => {
            await expect(
                insert(id(34), { origin: 'own', type: 'user_created', stmt: 'fromPerson' }),
            ).rejects.toMatchObject({
                code: CHECK_VIOLATION,
                constraint: 'recipes_origin_matches_triple',
            });
        });
    });

    describe('AE3: KTD2 table, UPDATE, from both writer generations', () => {
        it('only the triple moved: origin follows', async () => {
            await insert(id(40), { origin: 'own' });
            await pool.query(`UPDATE recipes SET statement_kind = NULL WHERE id = $1`, [id(40)]);

            expect((await read(id(40)))[0]).toBe('unstated');
        });

        it('only origin moved: the triple follows', async () => {
            await insert(id(41), { origin: 'own' });
            await pool.query(`UPDATE recipes SET origin = 'person' WHERE id = $1`, [id(41)]);

            expect(await read(id(41))).toEqual(['person', 'user_created', null, 'fromPerson']);
        });

        it('both moved and agreeing: accepted', async () => {
            await insert(id(42), { origin: 'own' });
            await pool.query(`UPDATE recipes SET origin = 'person', statement_kind = 'fromPerson' WHERE id = $1`, [
                id(42),
            ]);

            expect((await read(id(42)))[0]).toBe('person');
        });

        it('both moved and disagreeing: refused, and the row is unchanged (AE4)', async () => {
            await insert(id(43), { origin: 'own' });

            await expect(
                pool.query(`UPDATE recipes SET origin = 'person', statement_kind = NULL WHERE id = $1`, [id(43)]),
            ).rejects.toMatchObject({ code: CHECK_VIOLATION, constraint: 'recipes_origin_matches_triple' });
            expect(await read(id(43))).toEqual(['own', 'user_created', null, 'authored']);
        });

        it('neither moved (a title edit): a no-op for both sides', async () => {
            await insert(id(44), { origin: 'person' });
            await pool.query(`UPDATE recipes SET title = 'Edited' WHERE id = $1`, [id(44)]);

            expect(await read(id(44))).toEqual(['person', 'user_created', null, 'fromPerson']);
        });

        it('a triple that maps to nothing is refused by the mapping, not guessed (SQLSTATE 20000)', async () => {
            await insert(id(45), { origin: 'own' });

            await expect(
                pool.query(`UPDATE recipes SET statement_kind = 'source' WHERE id = $1`, [id(45)]),
            ).rejects.toMatchObject(REFUSED_BY_ORIGIN_OF);
        });
    });

    describe('AE5 (other rows): ordinary writes of a canonical row', () => {
        it('a title edit of a backfilled canonical row succeeds', async () => {
            await insert(id(50), { type: 'imported_paid', kind: 'paid_site', stmt: 'source' });
            await pool.query(`UPDATE recipes SET title = 'Edited' WHERE id = $1`, [id(50)]);

            expect((await read(id(50)))[0]).toBe('paidSite');
        });

        it('a clone inserted with the triple only is mapped, and inherits the from-person attestation of its source', async () => {
            await insert(id(51), { type: 'user_created', kind: null, stmt: 'fromPerson' });
            await roleDb.asOwner((client) =>
                client.query(
                    `INSERT INTO recipe_statement_attestations (recipe_id, recipe_ref, account_id, mode, choice, wording_version, locale, action)
                     VALUES ($1, $1, $2, 'explicit', 'fromPerson', 'fromPerson.v1', 'en', 'update')`,
                    [id(51), OWNER_ID],
                ),
            );
            await insert(id(52), { type: 'imported_public', kind: null, stmt: null, clonedFromId: id(51) });

            // Not the column default: only the sync trigger can have derived it from the triple.
            expect((await read(id(52)))[0]).toBe('publicDomain');

            const { rows } = await pool.query<{ choice: string }>(
                `SELECT choice FROM recipe_statement_attestations WHERE recipe_id = $1`,
                [id(52)],
            );

            expect(rows.map((row) => row.choice)).toEqual(['fromPerson']);
        });
    });

    describe('the constraint trigger demands evidence for a stated origin', () => {
        it('fires on an origin-only update', async () => {
            await insert(id(60), { origin: 'own' });

            await expect(
                pool.query(`UPDATE recipes SET origin = 'book' WHERE id = $1`, [id(60)]),
            ).rejects.toMatchObject({ message: expect.stringContaining('no recipe_source_evidence row') as unknown });
        });

        it('fires on a source_kind-only (previous release) update of the triple', async () => {
            await insert(id(61), { origin: 'own' });

            await expect(
                pool.query(
                    `UPDATE recipes SET source_type = 'imported_physical', source_kind = 'book', statement_kind = 'source' WHERE id = $1`,
                    [id(61)],
                ),
            ).rejects.toMatchObject({ message: expect.stringContaining('no recipe_source_evidence row') as unknown });
        });
    });

    describe('AE17: the correction table pair', () => {
        async function correction(extraColumns: string, extraValues: unknown[]): Promise<void> {
            const extraPlaceholders = extraValues.length === 0 ? '' : ', ' + placeholders(extraValues.length, 2);

            await pool.query(
                `INSERT INTO recipe_source_corrections
                     (recipe_id, actor_account_id, old_source_type, new_source_type, old_statement_kind, new_statement_kind,
                      ground, reason${extraColumns})
                 VALUES ($1, 'staff-1', 'user_created', 'user_created', 'authored', NULL, 'ownerConfirmedByAccountEmail', 'r'
                         ${extraPlaceholders})`,
                [id(70), ...extraValues],
            );
        }

        it('a previous-release insert (triple only) is filled', async () => {
            await insert(id(70), { origin: 'own' });
            await correction('', []);

            const { rows } = await pool.query<{ old_origin: string; new_origin: string }>(
                `SELECT old_origin, new_origin FROM recipe_source_corrections WHERE recipe_id = $1`,
                [id(70)],
            );

            expect(rows).toEqual([{ old_origin: 'own', new_origin: 'unstated' }]);
        });

        it('an insert whose new_origin disagrees with its triple is refused', async () => {
            await insert(id(70), { origin: 'own' });

            await expect(correction(', new_origin', ['book'])).rejects.toMatchObject({
                code: CHECK_VIOLATION,
                constraint: 'recipe_source_corrections_new_origin_matches',
            });
        });

        it('an insert whose old_origin is not a value is refused', async () => {
            await insert(id(70), { origin: 'own' });

            await expect(correction(', old_origin', ['elsewhere'])).rejects.toMatchObject({
                code: CHECK_VIOLATION,
                constraint: 'recipe_source_corrections_old_origin_check',
            });
        });
    });

    describe('catalog: each moved function reads origin and no longer the triple', () => {
        const MOVED = [
            'recipe_needs_statement',
            'recipe_is_from_person',
            'recipes_clone_inherits_from_person',
            'recipes_stated_source_has_evidence',
            'recipe_giver_grant_refusal',
            'recipe_from_person_unpermitted',
            'recipe_giver_name_consented',
        ];

        it.each(MOVED)('%s', async (name) => {
            const { rows } = await pool.query<{ prosrc: string }>(`SELECT prosrc FROM pg_proc WHERE proname = $1`, [
                name,
            ]);

            expect(rows).toHaveLength(1);
            expect(rows[0]?.prosrc).not.toMatch(/\b(r|NEW)\.(source_type|source_kind|statement_kind)\b/);
            expect(rows[0]?.prosrc).toMatch(/(r|NEW)\.origin/);
        });

        it('recipe_held_from_readers still reads the triple (R2a)', async () => {
            const { rows } = await pool.query<{ prosrc: string }>(
                `SELECT prosrc FROM pg_proc WHERE proname = 'recipe_held_from_readers'`,
            );

            expect(rows[0]?.prosrc).toMatch(/r\.source_type/);
        });

        it('the constraint trigger names origin in UPDATE OF and in its WHEN', async () => {
            const { rows } = await pool.query<{ def: string }>(
                `SELECT pg_get_triggerdef(oid) AS def FROM pg_trigger WHERE tgname = 'recipes_stated_source_has_evidence'`,
            );

            expect(rows[0]?.def).toMatch(/UPDATE OF [^)]*origin/);
            expect(rows[0]?.def).toMatch(/WHEN .*new\.origin/i);
        });
    });

    describe('a second oracle, on behaviour: with the sync trigger and the matching CHECK off', () => {
        it('recipe_is_from_person follows origin and the read rule still follows the triple', async () => {
            await roleDb.asOwner(async (client) => {
                await client.query('BEGIN');
                await client.query('ALTER TABLE recipes DROP CONSTRAINT recipes_origin_matches_triple');
                await client.query('ALTER TABLE recipes DISABLE TRIGGER recipes_origin_sync');

                const insertRaw = async (n: number, origin: string): Promise<void> => {
                    await client.query(
                        `INSERT INTO recipes (id, owner_id, title, description, prep_time_minutes, cook_time_minutes,
                                              total_time_minutes, servings, visibility, status, origin, source_url)
                         VALUES ($1, $2, 'Oracle', '', 1, 1, 2, 4, 'private', 'draft', $3, 'https://example.com/r')`,
                        [id(n), OWNER_ID, origin],
                    );
                };

                await insertRaw(80, 'person');
                await insertRaw(81, 'webPage');

                const answers = await client.query<{ person: boolean; held_web: boolean }>(
                    `SELECT recipe_is_from_person($1) AS person,
                            (SELECT recipe_held_from_readers(r, $3::jsonb) FROM recipes r WHERE r.id = $2) AS held_web`,
                    [id(80), id(81), JSON.stringify(['imported_paid:'])],
                );

                expect(answers.rows[0]).toEqual({ person: true, held_web: false });

                await client.query('ROLLBACK');
            });
        });
    });
});
