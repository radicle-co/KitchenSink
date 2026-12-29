/**
 * Migration 0098 — `recipe_held_from_readers` and `recipe_has_cook_source_evidence`, asserted against a real Docker
 * PostgreSQL as the SERVICE role (ADR-0039, ADR-0105).
 *
 * The read rule's hold has these terms among others: the correction hold column, cook-captured third-party evidence
 * (rows with `capture <> 'staffCorrection'`), and a private-only label read from the BOUND keys argument. Every expected
 * value below is written by hand; none is derived from the function under test or from `PRIVATE_ONLY_SOURCE_KEYS` except where a case
 * is explicitly about the bound argument.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

import { PRIVATE_ONLY_SOURCE_KEYS } from '@kitchensink/recipe-core';

import { insertRow } from '../../support/insertRow.js';
import { insertSourceRecord } from '../../support/insertSourceRecord.js';
import { recipeDb } from '../../support/roleDb.js';

const roleDb = recipeDb();
const OWNER_ID = '01JU7HELDREADERS0000000OWNER';
const ID_PREFIX = '88888888-8888-4888-8888-0000002';
const rid = (n: number): string => `${ID_PREFIX}${String(n).padStart(5, '0')}`;
const KEYS = JSON.stringify(PRIVATE_ONLY_SOURCE_KEYS);

interface Evidence {
    readonly capture: 'pastedPage' | 'editorLink' | 'editorCitation' | 'importFile' | 'staffCorrection';
    readonly sourceUrl?: string;
    readonly sourceDomain?: string;
    readonly sourceKind?: 'public_web' | 'book' | 'paid_site';
    readonly citation?: string;
    readonly pasteDigest?: string;
}

const WEB: Evidence = {
    capture: 'editorLink',
    sourceUrl: 'https://www.allrecipes.com/recipe/1/soup/',
    sourceDomain: 'allrecipes.com',
    sourceKind: 'public_web',
};
const BOOK: Evidence = { capture: 'editorCitation', sourceKind: 'book', citation: 'A Cookbook, p. 3' };
const PAID: Evidence = { capture: 'editorCitation', sourceKind: 'paid_site', citation: 'Paid Site, issue 4' };
const PASTE_NO_DOMAIN: Evidence = { capture: 'pastedPage', pasteDigest: 'a'.repeat(64) };
const STAFF_BOOK: Evidence = { capture: 'staffCorrection', sourceKind: 'book', citation: 'A Cookbook, p. 3' };

describe('recipe_held_from_readers (migration 0098)', () => {
    let pool: pg.Pool;

    beforeAll(() => {
        pool = new pg.Pool({ connectionString: roleDb.appUrl });
    });

    afterEach(async () => {
        await pool.query(`DELETE FROM recipes WHERE id::text LIKE $1`, [`${ID_PREFIX}%`]);
    });

    afterAll(async () => {
        await pool.end();
    });

    /** Insert an own-label recipe (user_created, no kind) with its evidence in one transaction. */
    async function seed(n: number, evidence: readonly Evidence[], hold = false): Promise<string> {
        const client = await pool.connect();

        try {
            await client.query('BEGIN');
            await client.query(
                `INSERT INTO recipes (id, owner_id, title, description, prep_time_minutes, cook_time_minutes,
                                      total_time_minutes, servings, visibility, status, source_type, source_correction_hold)
                 VALUES ($1, $2, 'Held suite', '', 1, 1, 2, 4, 'private', 'draft', 'user_created', $3)`,
                [rid(n), OWNER_ID, hold],
            );

            for (const e of evidence) {
                await client.query(
                    `INSERT INTO recipe_source_evidence (recipe_id, capture, source_url, source_key, source_domain,
                                                         source_kind, citation, paste_digest)
                     VALUES ($1, $2, $3, $3, $4, $5, $6, $7)`,
                    [
                        rid(n),
                        e.capture,
                        e.sourceUrl ?? null,
                        e.sourceDomain ?? null,
                        e.sourceKind ?? null,
                        e.citation ?? null,
                        e.pasteDigest ?? null,
                    ],
                );
            }

            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }

        return rid(n);
    }

    async function heldOf(id: string, keys: string = KEYS): Promise<boolean | null> {
        const { rows } = await pool.query<{ held: boolean | null }>(
            `SELECT recipe_held_from_readers(r, $2::jsonb) AS held FROM recipes r WHERE r.id = $1`,
            [id, keys],
        );

        return rows[0]?.held ?? null;
    }

    async function evidenceOf(id: string): Promise<boolean | null> {
        const { rows } = await pool.query<{ e: boolean | null }>(
            `SELECT recipe_has_cook_source_evidence($1::uuid) AS e`,
            [id],
        );

        return rows[0]?.e ?? null;
    }

    /** A built row value: the label and hold only, for a direct call with no table row behind it. */
    async function builtHeld(
        sourceType: string,
        sourceKind: string | null,
        hold: boolean,
        keys: string = KEYS,
    ): Promise<boolean | null> {
        const { rows } = await pool.query<{ held: boolean | null }>(
            `SELECT recipe_held_from_readers(
                 jsonb_populate_record(NULL::recipes, $1::jsonb), $2::jsonb) AS held`,
            [
                JSON.stringify({
                    id: '88888888-8888-4888-8888-999999999999',
                    source_correction_hold: hold,
                    source_type: sourceType,
                    ...(sourceKind === null ? {} : { source_kind: sourceKind }),
                }),
                keys,
            ],
        );

        return rows[0]?.held ?? null;
    }

    it.each([
        ['cook evidence with a domain', [WEB], true],
        ['cook evidence, a book', [BOOK], true],
        ['cook evidence, a paid site', [PAID], true],
        ['a pasted page with no domain (main rule, po-confirmed)', [PASTE_NO_DOMAIN], false],
        ['no evidence', [], false],
        ['only a staffCorrection row', [STAFF_BOOK], false],
        ['staffCorrection book + cook book', [STAFF_BOOK, BOOK], true],
        ['staffCorrection book + cook pasted page with no domain', [STAFF_BOOK, PASTE_NO_DOMAIN], false],
    ] as const)('evidence term and read function on an own label: %s', async (_name, evidence, expected) => {
        const id = await seed(1, evidence);

        expect(await evidenceOf(id)).toBe(expected);
        expect(await heldOf(id)).toBe(expected);
    });

    it('does not count evidence of another recipe', async () => {
        await seed(1, [WEB]);
        const other = await seed(2, []);

        expect(await evidenceOf(other)).toBe(false);
        expect(await heldOf(other)).toBe(false);
    });

    it('is held by the hold column alone, with and without evidence', async () => {
        expect(await heldOf(await seed(1, [], true))).toBe(true);
        expect(await heldOf(await seed(2, [WEB], true))).toBe(true);
        expect(await heldOf(await seed(3, [], false))).toBe(false);
    });

    it('is held for a hold on every label, by a built row', async () => {
        for (const [type, kind] of [
            ['user_created', null],
            ['imported_public', null],
            ['imported_physical', 'book'],
            ['imported_paid', 'paid_site'],
            ['imported_public', 'public_web'],
        ] as const) {
            expect(await builtHeld(type, kind, true)).toBe(true);
        }
    });

    it.each([
        ['imported_physical', 'book', true],
        ['imported_paid', 'paid_site', true],
        ['imported_public', 'public_web', true],
        ['user_created', null, false],
        ['imported_public', null, false],
    ] as const)('label %s:%s is held=%s with the production keys (strict boolean)', async (type, kind, expected) => {
        expect(await builtHeld(type, kind, false)).toBe(expected);
    });

    it('reads the bound keys, never a constant: a label absent from the argument is not held', async () => {
        expect(await builtHeld('imported_physical', 'book', false, JSON.stringify([]))).toBe(false);
        expect(await builtHeld('imported_physical', 'book', false, JSON.stringify(['imported_physical:book']))).toBe(
            true,
        );
        expect(await builtHeld('imported_paid', 'paid_site', false, JSON.stringify(['imported_physical:book']))).toBe(
            false,
        );
    });

    it('answers strict true or false for a stored row, never NULL', async () => {
        expect(await heldOf(await seed(1, []))).toBe(false);
        expect(await heldOf(await seed(2, [BOOK]))).toBe(true);
    });

    it('equals the write-side recipe_holds_third_party_source on cook-only evidence and differs on staff-only evidence (KTD-3)', async () => {
        const cases: ReadonlyArray<readonly [number, readonly Evidence[]]> = [
            [1, [WEB]],
            [2, [BOOK]],
            [3, [PASTE_NO_DOMAIN]],
            [4, []],
        ];

        for (const [n, evidence] of cases) {
            const id = await seed(n, evidence);
            const { rows } = await pool.query<{ w: boolean }>(`SELECT recipe_holds_third_party_source($1) AS w`, [id]);

            expect(await evidenceOf(id)).toBe(rows[0]?.w);
        }

        const staffOnly = await seed(5, [STAFF_BOOK]);
        const { rows } = await pool.query<{ w: boolean }>(`SELECT recipe_holds_third_party_source($1) AS w`, [
            staffOnly,
        ]);

        expect(rows[0]?.w).toBe(true);
        expect(await evidenceOf(staffOnly)).toBe(false);
    });

    // Migration 0100: the fourth term. A from-person recipe stays hidden after a clear, until a family source type ships (ADR-0106).
    describe('the from-person term (migration 0100)', () => {
        type Statement = 'fromPerson' | 'authored' | null;

        async function seedPerson(
            n: number,
            over: { statement: Statement; attested: boolean; hold: boolean; visibility: 'public' | 'private' },
        ): Promise<string> {
            const id = rid(n);

            await pool.query(
                `INSERT INTO recipes (id, owner_id, title, description, prep_time_minutes, cook_time_minutes,
                                      total_time_minutes, servings, visibility, status, source_type, statement_kind,
                                      source_correction_hold)
                 VALUES ($1, $2, 'From person', '', 1, 1, 2, 4, $3, 'draft', 'user_created', $4, $5)`,
                [id, OWNER_ID, over.visibility, over.statement, over.hold],
            );

            if (over.attested) {
                await pool.query(
                    `INSERT INTO recipe_statement_attestations (recipe_id, recipe_ref, account_id, mode, choice, wording_version,
                                                                locale, action)
                     VALUES ($1, $1, $2, 'explicit', 'fromPerson', 'fromPerson.v1', 'en', 'update')`,
                    [id, OWNER_ID],
                );
            }

            return id;
        }

        // [statement, attested, from person?]: the stored statement wins; a past attestation counts only when there is none.
        const SHAPES = [
            ['a plain recipe (no statement, no attestation)', null, false, false],
            ['a stored fromPerson statement', 'fromPerson', false, true],
            ['a NULL statement with a past fromPerson attestation', null, true, true],
            ['an authored statement that replaced a past attestation', 'authored', true, false],
        ] as const;

        it.each(
            SHAPES.flatMap((shape) =>
                [true, false].flatMap((hold) =>
                    (['public', 'private'] as const).map((visibility) => [...shape, hold, visibility] as const),
                ),
            ),
        )(
            '%s, hold %s, %s: held from readers is hold OR from-person',
            async (_name, statement, attested, person, hold, visibility) => {
                const id = await seedPerson(40, { statement, attested, hold, visibility });

                expect(await heldOf(id)).toBe(hold || person);
            },
        );

        it('stays hidden after a clear: hold true to false leaves a from-person recipe held', async () => {
            const id = await seedPerson(41, {
                statement: 'fromPerson',
                attested: false,
                hold: true,
                visibility: 'public',
            });
            const client = await pool.connect();

            try {
                await client.query('BEGIN');
                await client.query(
                    `INSERT INTO recipe_source_hold_clears (recipe_id, cause, actor_account_id, reason) VALUES ($1, 'staff', 'staff01', 'mistake')`,
                    [id],
                );
                await client.query(`UPDATE recipes SET source_correction_hold = false WHERE id = $1`, [id]);
                await client.query('COMMIT');
            } finally {
                client.release();
            }

            expect(await heldOf(id)).toBe(true);
        });
    });

    // Migration 0112: the fifth term. Only a public version can have the hold (T410).
    describe('the wording term (migration 0112)', () => {
        /** A public version, or a cook's copy of one, on a page of its own. */
        async function seedVersion(n: number, over: Record<string, unknown> = {}): Promise<string> {
            const record = await insertSourceRecord(pool);
            const origin = over['origin'] ?? 'commiseWritten';

            await insertRow(pool, 'recipes', {
                id: rid(n),
                owner_id: OWNER_ID,
                title: 'Public version',
                description: '',
                prep_time_minutes: 1,
                cook_time_minutes: 1,
                total_time_minutes: 2,
                servings: 4,
                visibility: 'public',
                status: 'draft',
                origin,
                source_record_id: record.id,
                source_page_key: origin === 'commiseWritten' ? record.page_key : null,
                public_credit: 'free',
                ...over,
            });

            return rid(n);
        }

        it('reads a public version and its copy without a hold', async () => {
            expect(await heldOf(await seedVersion(50))).toBe(false);
            expect(await heldOf(await seedVersion(51, { origin: 'unstated' }))).toBe(false);
        });

        it('is held by the wording hold alone', async () => {
            expect(await heldOf(await seedVersion(52, { wording_hold: true }))).toBe(true);
        });

        it('refuses a copy that carries the hold', async () => {
            await expect(seedVersion(53, { origin: 'unstated', wording_hold: true })).rejects.toMatchObject({
                code: '23514',
                constraint: 'recipes_wording_hold_public_version',
            });
        });

        // Each older term keeps a held version held: nothing is lost beside the new one.
        it.each([
            ['the correction hold', { source_correction_hold: true }, []],
            ['cook evidence', {}, [BOOK]],
        ] as const)('stays held with the hold and %s', async (_name, over, evidence) => {
            const id = await seedVersion(54, { wording_hold: true, ...over });

            for (const e of evidence) {
                await insertRow(pool, 'recipe_source_evidence', {
                    recipe_id: id,
                    capture: e.capture,
                    source_kind: e.sourceKind,
                    citation: e.citation,
                });
            }

            expect(await heldOf(id)).toBe(true);
        });

        it('stays held with the hold and a past from-person attestation', async () => {
            const id = await seedVersion(55, { wording_hold: true });

            await insertRow(pool, 'recipe_statement_attestations', {
                recipe_id: id,
                recipe_ref: id,
                account_id: OWNER_ID,
                mode: 'explicit',
                choice: 'fromPerson',
                wording_version: 'fromPerson.v1',
                locale: 'en',
                action: 'update',
            });

            expect(await heldOf(id)).toBe(true);
        });

        it('stays held with the hold and a private-only label, by a built row', async () => {
            const { rows } = await pool.query<{ held: boolean }>(
                `SELECT recipe_held_from_readers(jsonb_populate_record(NULL::recipes, $1::jsonb), $2::jsonb) AS held`,
                [
                    JSON.stringify({
                        id: rid(56),
                        source_type: 'imported_paid',
                        source_kind: 'paid_site',
                        wording_hold: true,
                    }),
                    KEYS,
                ],
            );

            expect(rows.at(0)?.held).toBe(true);
        });

        it('answers false, never NULL, for a built row that names no hold', async () => {
            expect(await builtHeld('user_created', null, false)).toBe(false);
        });

        it('is STABLE, PARALLEL SAFE and pins its search path', async () => {
            const { rows } = await pool.query<{ provolatile: string; proparallel: string; proconfig: string[] }>(
                `SELECT provolatile, proparallel, proconfig FROM pg_proc WHERE proname = 'recipe_held_from_readers'`,
            );

            expect(rows).toEqual([
                { provolatile: 's', proparallel: 's', proconfig: ['search_path=pg_catalog, public, pg_temp'] },
            ]);
        });
    });
});
