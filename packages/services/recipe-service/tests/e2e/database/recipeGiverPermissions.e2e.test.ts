/**
 * Migrations 0122 and 0123 — a cook's confirmation that the person a recipe is from agreed (ADR-0109), asserted against a real
 * PostgreSQL as the SERVICE role. Every expected value is written by hand; none is derived from the function under test.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

import { PRIVATE_ONLY_SOURCE_KEYS } from '@kitchensink/recipe-core';

import { insertRow } from '../../support/insertRow.js';
import { recipeDb } from '../../support/roleDb.js';

const byText = (a: string, b: string): number => a.localeCompare(b);
const roleDb = recipeDb();
const KEYS = JSON.stringify(PRIVATE_ONLY_SOURCE_KEYS);
const ANA = '01JGIVERANA00000000000000A';
const BEN = '01JGIVERBEN00000000000000B';
const STAFF = '01JGIVERSTAFF000000000000S';
const ID_PREFIX = '99999999-9999-4999-8999-';
const rid = (n: number): string => `${ID_PREFIX}${String(n).padStart(12, '0')}`;

describe('recipe_giver_permissions (migration 0122)', () => {
    let pool: pg.Pool;
    let seq = 0;

    beforeAll(() => {
        pool = new pg.Pool({ connectionString: roleDb.appUrl });
    });

    afterEach(async () => {
        await pool.query(`UPDATE recipes SET cloned_from_id = NULL WHERE id::text LIKE $1`, [`${ID_PREFIX}%`]);
        await pool.query(`DELETE FROM recipes WHERE id::text LIKE $1`, [`${ID_PREFIX}%`]);
        await pool.query(`DELETE FROM account_erasure_jobs WHERE owner_id = ANY($1)`, [[ANA, BEN, STAFF]]);
        await pool.query(`DELETE FROM author_handles WHERE user_id = ANY($1)`, [[ANA, BEN, STAFF]]);
        await pool.query(`DELETE FROM test_reset_jobs WHERE user_id = ANY($1)`, [[ANA, BEN, STAFF]]);
    });

    afterAll(async () => {
        await pool.end();
    });

    interface RecipeOptions {
        readonly owner?: string;
        /** `null` leaves the recipe unstated. */
        readonly stated?: 'fromPerson' | 'authored' | null;
        /** The account whose attestation row is written; `null` writes none. */
        readonly attestedBy?: string | null;
        readonly clonedFrom?: string;
        readonly deleted?: boolean;
        readonly visibility?: 'public' | 'private';
        readonly hold?: boolean;
    }

    async function attest(id: string, account: string): Promise<void> {
        await insertRow(pool, 'recipe_statement_attestations', {
            recipe_id: id,
            recipe_ref: id,
            account_id: account,
            mode: 'explicit',
            choice: 'fromPerson',
            wording_version: 'statement.v1',
            locale: 'en',
            action: 'create',
        });
    }

    /** A recipe the owner says is from another person, with her attestation row, unless the options say otherwise. */
    async function recipe(options: RecipeOptions = {}): Promise<string> {
        const {
            owner = ANA,
            stated = 'fromPerson',
            attestedBy = stated === 'fromPerson' && options.clonedFrom === undefined ? owner : null,
            visibility = 'private',
        } = options;
        const id = rid(++seq);

        await insertRow(pool, 'recipes', {
            id,
            owner_id: owner,
            title: 'Soup',
            description: '',
            prep_time_minutes: 1,
            cook_time_minutes: 1,
            total_time_minutes: 2,
            servings: 4,
            visibility,
            status: 'published',
            source_type: 'user_created',
            statement_kind: stated,
            source_correction_hold: options.hold ?? false,
            cloned_from_id: options.clonedFrom ?? null,
            deleted_at: options.deleted === true ? new Date() : null,
        });

        if (attestedBy !== null) {
            await attest(id, attestedBy);
        }

        return id;
    }

    interface ActOptions {
        readonly actor?: string;
        readonly namesGiver?: boolean;
        readonly familyRef?: string;
        readonly extra?: Record<string, unknown>;
    }

    async function act(
        client: pg.Pool | pg.PoolClient,
        id: string,
        kind: 'granted' | 'revoked' | 'namingWithdrawn',
        options: ActOptions = {},
    ): Promise<{ family_ref: string }> {
        const granted = kind === 'granted';

        return insertRow<{ family_ref: string }>(client, 'recipe_giver_permissions', {
            recipe_ref: id,
            recipe_id: id,
            family_ref: options.familyRef ?? id,
            act: kind,
            actor_account_id: options.actor ?? (kind === 'revoked' ? STAFF : ANA),
            ...(granted
                ? {
                      wording_version: 'giverPermission.v1',
                      locale: 'en',
                      terms_version: 'terms.v1',
                      names_giver: options.namesGiver ?? false,
                  }
                : {}),
            ...(kind === 'revoked' ? { revoke_reason: 'notice' } : {}),
            ...options.extra,
        });
    }

    async function held(id: string): Promise<boolean> {
        const { rows } = await pool.query<{ held: boolean }>(
            'SELECT recipe_held_from_readers(r, $2::jsonb) AS held FROM recipes r WHERE r.id = $1',
            [id, KEYS],
        );

        return rows[0].held;
    }

    async function refusal(id: string, account = ANA): Promise<string | null> {
        const { rows } = await pool.query<{ reason: string | null }>(
            'SELECT recipe_giver_grant_refusal($1, $2) AS reason',
            [id, account],
        );

        return rows[0].reason;
    }

    async function family(id: string): Promise<string[]> {
        const { rows } = await pool.query<{ id: string }>('SELECT recipe_giver_family($1) AS id', [id]);

        return rows.map((row) => row.id).sort(byText);
    }

    async function transaction(work: (client: pg.PoolClient) => Promise<void>): Promise<void> {
        const client = await pool.connect();

        try {
            await client.query('BEGIN');
            await work(client);
            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    const nameIt = (id: string, name: string | null): Promise<unknown> =>
        pool.query('UPDATE recipes SET giver_name = $2 WHERE id = $1', [id, name]);

    describe('the read rule', () => {
        it('holds a from-person recipe without a grant, lifts it with one, and holds it again after a withdrawal', async () => {
            const id = await recipe();
            const sibling = await recipe();

            expect(await held(id)).toBe(true);
            await act(pool, id, 'granted');
            expect(await held(id)).toBe(false);
            expect(await held(sibling)).toBe(true);
            await act(pool, id, 'revoked');
            expect(await held(id)).toBe(true);
        });

        it('holds a granted recipe again once its origin is no longer person, though it still counts as from a person', async () => {
            const id = await recipe();

            await act(pool, id, 'granted');
            await pool.query('UPDATE recipes SET statement_kind = NULL WHERE id = $1', [id]);

            expect(await held(id)).toBe(true);
        });

        it('keeps a granted recipe with a correction hold hidden', async () => {
            const id = await recipe({ hold: true });

            await act(pool, id, 'granted');

            expect(await held(id)).toBe(true);
        });

        it('keeps a granted public recipe keepable, and says fromPerson once it is withdrawn', async () => {
            const id = await recipe({ visibility: 'public' });
            const reason = async (): Promise<string | null> =>
                (
                    await pool.query<{ reason: string | null }>(
                        'SELECT recipe_not_keepable_reason(r, $2::jsonb) AS reason FROM recipes r WHERE r.id = $1',
                        [id, KEYS],
                    )
                ).rows[0].reason;

            await act(pool, id, 'granted');
            expect(await reason()).toBeNull();
            await act(pool, id, 'revoked');
            expect(await reason()).toBe('fromPerson');
        });
    });

    describe('who may take a grant', () => {
        it('answers each reason alone, and nothing for a recipe that may', async () => {
            const own = await recipe();
            const authored = await recipe({ stated: 'authored' });
            const unattested = await recipe({ attestedBy: null });
            const otherAttested = await recipe();
            const withdrawn = await recipe();

            await attest(otherAttested, BEN);
            await act(pool, withdrawn, 'granted');
            await act(pool, withdrawn, 'revoked');

            expect(await refusal(own)).toBeNull();
            expect(await refusal(authored)).toBe('NOT_FROM_PERSON');
            expect(await refusal(own, BEN)).toBe('NOT_STATED_BY_OWNER');
            expect(await refusal(unattested)).toBe('NOT_STATED_BY_OWNER');
            expect(await refusal(otherAttested)).toBe('NOT_STATED_BY_OWNER');
            expect(await refusal(withdrawn)).toBe('REVOKED');
        });

        it('refuses the insert with the same reason', async () => {
            const authored = await recipe({ stated: 'authored' });

            await expect(act(pool, authored, 'granted')).rejects.toThrow('NOT_FROM_PERSON');
        });

        it('lets a copy of her own recipe pass, and not a copy of a recipe only staff marked', async () => {
            const own = await recipe();
            const marked = await recipe({ attestedBy: null });

            expect(await refusal(await recipe({ clonedFrom: own }))).toBeNull();
            expect(await refusal(await recipe({ clonedFrom: marked }))).toBe('NOT_STATED_BY_OWNER');
        });

        it('never lets another cook take a grant on a copy, however the copy is held', async () => {
            const original = await recipe();
            const copy = await recipe({ owner: BEN, stated: null, clonedFrom: original });

            await pool.query(`UPDATE recipes SET statement_kind = 'fromPerson' WHERE id = $1`, [copy]);
            await attest(copy, BEN);

            const second = await recipe({ owner: BEN, clonedFrom: copy });

            expect(await refusal(copy, BEN)).toBe('NOT_STATED_BY_OWNER');
            expect(await refusal(second, BEN)).toBe('NOT_STATED_BY_OWNER');

            await pool.query('UPDATE recipes SET cloned_from_id = NULL WHERE id = $1', [copy]);
            expect(await refusal(copy, BEN)).toBe('NOT_STATED_BY_OWNER');

            await pool.query(`INSERT INTO account_erasure_jobs (owner_id, status) VALUES ($1, 'running')`, [ANA]);
            await pool.query(
                `UPDATE recipe_statement_attestations SET account_id = 'erased_' || repeat('a', 32) WHERE account_id = $1`,
                [ANA],
            );
            expect(await refusal(copy, BEN)).toBe('NOT_STATED_BY_OWNER');
        });
    });

    describe('the family', () => {
        it('refuses a grant below a withdrawn recipe, above a withdrawn copy, and on a sister copy', async () => {
            const original = await recipe();
            const middle = await recipe({ clonedFrom: original, deleted: true });
            const grandchild = await recipe({ clonedFrom: middle });
            const sister = await recipe({ clonedFrom: original });

            await act(pool, grandchild, 'granted');
            await act(pool, grandchild, 'revoked');

            expect(await refusal(original)).toBe('REVOKED');
            expect(await refusal(sister)).toBe('REVOKED');
            expect(await family(sister)).toStrictEqual([original, middle, grandchild, sister].sort(byText));
            expect(await refusal(await recipe({ clonedFrom: grandchild }))).toBe('REVOKED');
        });

        it('stops at the owner', async () => {
            const hers = await recipe();
            const his = await recipe({ owner: BEN, stated: null, clonedFrom: hers });
            const hisOwn = await recipe({ owner: BEN });
            const hersFromHis = await recipe({ clonedFrom: hisOwn });

            expect(await family(hers)).toStrictEqual([hers]);
            expect(await family(his)).toStrictEqual([his]);
            expect(await family(hersFromHis)).toStrictEqual([hersFromHis]);
        });

        it('stamps the family of a grant, whatever the statement sends, and a later act takes it', async () => {
            const original = await recipe();
            const copy = await recipe({ clonedFrom: original });

            const granted = await act(pool, copy, 'granted', { familyRef: copy });
            const revoked = await act(pool, copy, 'revoked', { familyRef: copy });

            expect(granted.family_ref).toBe(original);
            expect(revoked.family_ref).toBe(original);
        });

        it('keeps two recipes of one family together when the link between them is gone', async () => {
            const original = await recipe();
            const first = await recipe({ clonedFrom: original });
            const second = await recipe({ clonedFrom: original });
            const unrelated = await recipe();

            await act(pool, first, 'granted');
            await act(pool, second, 'granted');
            await act(pool, unrelated, 'granted');
            await pool.query('UPDATE recipes SET cloned_from_id = NULL WHERE id = ANY($1)', [[first, second]]);

            expect(await family(first)).toStrictEqual([first, second].sort(byText));
        });
    });

    describe('the acts', () => {
        it.each(['queued', 'running'])('refuses every act by an actor whose erasure job is %s', async (status) => {
            const id = await recipe();

            await act(pool, id, 'granted');
            await pool.query('INSERT INTO account_erasure_jobs (owner_id, status) VALUES ($1, $2)', [STAFF, status]);

            await expect(act(pool, id, 'revoked')).rejects.toThrow('account is being erased');
        });

        it('refuses an act by an erased account, and lets live staff withdraw an erased cook’s recipe', async () => {
            const id = await recipe();

            await act(pool, id, 'granted');
            await pool.query(
                `INSERT INTO author_handles (user_id, display_name, source_timestamp, erased_at) VALUES ($1, 'x', now(), now())`,
                [ANA],
            );

            await expect(act(pool, id, 'namingWithdrawn')).rejects.toThrow('account is being erased');
            await act(pool, id, 'revoked');
            await act(pool, id, 'namingWithdrawn', { actor: STAFF });
        });

        it.each(['queued', 'running'])('refuses every act by an actor whose test reset is %s', async (status) => {
            const id = await recipe();

            await act(pool, id, 'granted');
            await pool.query('INSERT INTO test_reset_jobs (user_id, status) VALUES ($1, $2)', [STAFF, status]);

            await expect(act(pool, id, 'revoked')).rejects.toThrow('account is being erased');
        });

        it('refuses an act that names no recipe', async () => {
            const id = await recipe();

            await expect(act(pool, id, 'granted', { extra: { recipe_id: null } })).rejects.toThrow(
                'an act names its recipe',
            );
        });

        it('records the time of the insert, whatever the statement sends', async () => {
            const id = await recipe();

            await act(pool, id, 'granted', { extra: { recorded_at: '2000-01-01T00:00:00Z' } });

            const { rows } = await pool.query<{ recent: boolean }>(
                `SELECT recorded_at > now() - interval '1 minute' AS recent FROM recipe_giver_permissions
                  WHERE recipe_ref = $1`,
                [id],
            );

            expect(rows).toStrictEqual([{ recent: true }]);
        });

        it('needs a grant before a withdrawal, and one of each act per recipe', async () => {
            const id = await recipe();

            await expect(act(pool, id, 'revoked')).rejects.toThrow('no grant');
            await act(pool, id, 'granted');
            await expect(act(pool, id, 'granted')).rejects.toMatchObject({ code: '23505' });
        });

        it.each<[string, Record<string, unknown>]>([
            ['a withdrawal reason outside the list', { revoke_reason: 'because' }],
            ['a wording on a withdrawal', { locale: 'en' }],
        ])('refuses %s', async (_label, extra) => {
            const id = await recipe();

            await act(pool, id, 'granted');

            await expect(act(pool, id, 'revoked', { extra })).rejects.toMatchObject({ code: '23514' });
        });

        it.each<[string, Record<string, unknown>, string]>([
            ['no wording', { wording_version: null }, 'grant_fields'],
            ['no locale', { locale: null }, 'grant_fields'],
            ['no terms version', { terms_version: null }, 'grant_fields'],
            ['no answer on the name', { names_giver: null }, 'grant_fields'],
            ['a recipe id other than its reference', { recipe_ref: rid(999_999) }, 'ref_matches'],
            ['a locale that is free text', { locale: 'en US' }, 'locale_check'],
        ])('refuses a grant with %s', async (_label, extra, rule) => {
            const id = await recipe();

            await expect(act(pool, id, 'granted', { extra })).rejects.toMatchObject({
                code: '23514',
                constraint: `recipe_giver_permissions_${rule}`,
            });
        });

        // A withdrawal, because the trigger refuses a grant by any account but the owner before the rule is read.
        it('refuses an erased actor of the wrong shape', async () => {
            const id = await recipe();

            await act(pool, id, 'granted');

            await expect(act(pool, id, 'revoked', { actor: 'erased_short' })).rejects.toMatchObject({
                code: '23514',
                constraint: 'recipe_giver_permissions_actor_shape',
            });
        });

        it('refuses a truncate', async () => {
            await expect(roleDb.asOwner((client) => client.query('TRUNCATE recipe_giver_permissions'))).rejects.toThrow(
                'append-only',
            );
        });

        it('refuses an update and a delete, and survives the delete of its recipe', async () => {
            const id = await recipe();

            await act(pool, id, 'granted');

            await expect(
                pool.query('UPDATE recipe_giver_permissions SET locale = $2 WHERE recipe_ref = $1', [id, 'de']),
            ).rejects.toThrow('append-only');
            await expect(
                pool.query('DELETE FROM recipe_giver_permissions WHERE recipe_ref = $1', [id]),
            ).rejects.toThrow('append-only');
            await expect(
                pool.query(
                    `UPDATE recipe_giver_permissions SET actor_account_id = 'erased_' || repeat('b', 32) WHERE recipe_ref = $1`,
                    [id],
                ),
            ).rejects.toThrow('append-only');

            await pool.query('DELETE FROM recipes WHERE id = $1', [id]);

            const { rows } = await pool.query(
                'SELECT recipe_id, actor_account_id FROM recipe_giver_permissions WHERE recipe_ref = $1',
                [id],
            );

            expect(rows).toStrictEqual([{ recipe_id: null, actor_account_id: ANA }]);
        });

        it('has no column for a name or for contact details', async () => {
            const { rows } = await pool.query<{ column_name: string }>(
                `SELECT column_name FROM information_schema.columns WHERE table_name = 'recipe_giver_permissions'`,
            );

            expect(rows.map((row) => row.column_name).sort(byText)).toStrictEqual(
                [
                    'id',
                    'recipe_ref',
                    'recipe_id',
                    'family_ref',
                    'act',
                    'actor_account_id',
                    'recorded_at',
                    'wording_version',
                    'locale',
                    'terms_version',
                    'names_giver',
                    'revoke_reason',
                ].sort(byText),
            );
        });
    });

    describe('a stored name', () => {
        const refused = { code: '23514' };

        it('is accepted only under an open grant that names the giver', async () => {
            const noGrant = await recipe();
            const unnamed = await recipe();
            const named = await recipe();

            await act(pool, unnamed, 'granted');
            await act(pool, named, 'granted', { namesGiver: true });

            await expect(nameIt(noGrant, 'Ruth')).rejects.toMatchObject(refused);
            await expect(nameIt(unnamed, 'Ruth')).rejects.toMatchObject(refused);
            await expect(nameIt(named, 'Ruth')).resolves.toBeDefined();
        });

        it.each(['', ' Ruth', 'x'.repeat(101)])('refuses the name %j', async (name) => {
            const id = await recipe();

            await act(pool, id, 'granted', { namesGiver: true });

            await expect(nameIt(id, name)).rejects.toMatchObject(refused);
        });

        it('cannot stay through a withdrawal, a correction away, or a withdrawn name', async () => {
            const id = await recipe();

            await act(pool, id, 'granted', { namesGiver: true });
            await nameIt(id, 'Ruth');

            await expect(act(pool, id, 'revoked')).rejects.toMatchObject(refused);
            await expect(
                pool.query(`UPDATE recipes SET statement_kind = 'authored' WHERE id = $1`, [id]),
            ).rejects.toMatchObject(refused);

            await transaction(async (client) => {
                await act(client, id, 'namingWithdrawn');
                await client.query('UPDATE recipes SET giver_name = NULL WHERE id = $1', [id]);
            });
            await expect(nameIt(id, 'Ruth')).rejects.toMatchObject(refused);
        });

        it('is judged at commit, so a name set and cleared in one transaction passes', async () => {
            const id = await recipe();

            await expect(
                transaction(async (client) => {
                    await client.query(`UPDATE recipes SET giver_name = 'Ruth' WHERE id = $1`, [id]);
                    await client.query('UPDATE recipes SET giver_name = NULL WHERE id = $1', [id]);
                }),
            ).resolves.toBeUndefined();
        });
    });

    it('marks every read function STABLE and PARALLEL SAFE', async () => {
        const { rows } = await pool.query<{ proname: string; provolatile: string; proparallel: string }>(
            `SELECT proname, provolatile, proparallel FROM pg_proc
              WHERE proname IN ('recipe_giver_family', 'recipe_giver_grant_refusal', 'recipe_giver_permission_open',
                                'recipe_from_person_unpermitted', 'recipe_held_from_readers')
              ORDER BY proname`,
        );

        expect(rows.map((row) => [row.proname, row.provolatile, row.proparallel])).toStrictEqual([
            ['recipe_from_person_unpermitted', 's', 's'],
            ['recipe_giver_family', 's', 's'],
            ['recipe_giver_grant_refusal', 's', 's'],
            ['recipe_giver_permission_open', 's', 's'],
            ['recipe_held_from_readers', 's', 's'],
        ]);
    });
});
