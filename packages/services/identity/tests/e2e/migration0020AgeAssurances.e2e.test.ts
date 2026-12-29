/**
 * Migration `0020_age_assurances`, against a real database (ADR-0116).
 *
 * ⛔ WHY THIS TIER. The key, the foreign key, the closed list of `basis`, the floor's range, the evidence a
 * self-attestation must carry, the form of the language and the service role's rights are all properties of
 * Postgres, and a mocked database answers whatever it is told.
 *
 * Runs as `identity_service` (ADR-0039), the role the deployed service holds. Each refusal is asserted by the name of
 * the CHECK, so a row refused by the wrong rule does not pass.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';

import { UserDAO } from '@kitchensink/identity-db';

import type { UserId } from '../../src/types/index.js';
import { identityDb } from '../support/roleDb.js';

const roleDb = identityDb();

/** A record that every rule admits; each row below changes what it is about. */
interface Attempt {
    readonly basis?: string;
    readonly floorMet?: number;
    readonly wordingVersion?: string | null;
    readonly locale?: string | null;
}

describe('0020_age_assurances (real Postgres)', () => {
    let pool: pg.Pool;
    let userId: UserId;

    beforeAll(() => {
        pool = new pg.Pool({ connectionString: roleDb.appUrl });
    });

    afterAll(async () => {
        await pool?.end();
    });

    beforeEach(async () => {
        await roleDb.truncate();
        const user = await new UserDAO(drizzle(pool)).upsertByIdentityId({
            identityId: 'sub_age',
            email: 'sub_age@example.com',
            name: 'A Cook',
        });
        userId = user.id;
    });

    async function insert(attempt: Attempt = {}): Promise<void> {
        const record = {
            basis: 'self_attested',
            floorMet: 16,
            wordingVersion: 'ageConfirm.v1',
            locale: 'de',
            ...attempt,
        };

        await pool.query('DELETE FROM age_assurances WHERE user_id = $1', [userId]);
        await pool.query(
            `INSERT INTO age_assurances (user_id, basis, floor_met, wording_version, locale)
             VALUES ($1, $2, $3, $4, $5)`,
            [userId, record.basis, record.floorMet, record.wordingVersion, record.locale],
        );
    }

    describe('the table', () => {
        it('has user_id as its primary key', async () => {
            const { rows } = await pool.query<{ column_name: string }>(
                `SELECT a.attname AS column_name
                   FROM pg_constraint c
                   JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
                  WHERE c.conrelid = 'public.age_assurances'::regclass AND c.contype = 'p'`,
            );

            expect(rows.map((row) => row.column_name)).toEqual(['user_id']);
        });

        it('references users(id) and cascades on delete', async () => {
            const { rows } = await pool.query<{ referenced: string; on_delete: string }>(
                `SELECT c.confrelid::regclass::text AS referenced, c.confdeltype AS on_delete
                   FROM pg_constraint c
                  WHERE c.conrelid = 'public.age_assurances'::regclass AND c.contype = 'f'`,
            );

            expect(rows).toEqual([{ referenced: 'users', on_delete: 'c' }]);
        });

        it('stamps asserted_at from the database clock', async () => {
            await insert();

            const { rows } = await pool.query<{ fresh: boolean }>(
                `SELECT asserted_at BETWEEN now() - interval '1 minute' AND now() AS fresh FROM age_assurances`,
            );

            expect(rows).toEqual([{ fresh: true }]);
        });
    });

    describe('the checks', () => {
        it.each(['self_attested', 'payment_verified', 'operator_reviewed'])('takes the basis %s', async (basis) => {
            await expect(insert({ basis })).resolves.toBeUndefined();
        });

        it('refuses another basis', async () => {
            await expect(insert({ basis: 'guessed' })).rejects.toMatchObject({
                constraint: 'age_assurances_basis_known',
            });
        });

        it.each([13, 14, 16])('takes the floor %i', async (floorMet) => {
            await expect(insert({ floorMet })).resolves.toBeUndefined();
        });

        it.each([12, 18])('refuses the floor %i', async (floorMet) => {
            await expect(insert({ floorMet })).rejects.toMatchObject({ constraint: 'age_assurances_floor_in_range' });
        });

        it('takes a payment record with neither wording nor language', async () => {
            await expect(
                insert({ basis: 'payment_verified', wordingVersion: null, locale: null }),
            ).resolves.toBeUndefined();
        });

        it.each([
            ['wording', { wordingVersion: null }],
            ['language', { locale: null }],
        ])('refuses a self-attestation with no %s', async (_missing, attempt) => {
            await expect(insert(attempt)).rejects.toMatchObject({
                constraint: 'age_assurances_self_attested_evidence',
            });
        });

        it('refuses a wording with no version', async () => {
            await expect(insert({ wordingVersion: 'ageConfirm' })).rejects.toMatchObject({
                constraint: 'age_assurances_wording_version_form',
            });
        });

        it.each(['de', 'es-419', 'zh-Hant-TW', 'en-abcdefgh-abcdefgh-abcdefgh-abcde'])(
            'takes the language %s',
            async (locale) => {
                await expect(insert({ locale })).resolves.toBeUndefined();
            },
        );

        it.each(['', 'd', 'en-abcdefgh-abcdefgh-abcdefgh-abcdef', 'de!', 'en\n'])(
            'refuses the language %j',
            async (locale) => {
                await expect(insert({ locale })).rejects.toMatchObject({
                    constraint: 'age_assurances_locale_form',
                });
            },
        );
    });

    describe('the service role (ADR-0039)', () => {
        it('can SELECT, INSERT, UPDATE and DELETE without a migration granting it', async () => {
            const { rows } = await pool.query<Record<string, boolean>>(
                `SELECT has_table_privilege(current_user, 'public.age_assurances', 'SELECT') AS "select",
                        has_table_privilege(current_user, 'public.age_assurances', 'INSERT') AS "insert",
                        has_table_privilege(current_user, 'public.age_assurances', 'UPDATE') AS "update",
                        has_table_privilege(current_user, 'public.age_assurances', 'DELETE') AS "delete"`,
            );

            expect(rows).toEqual([{ select: true, insert: true, update: true, delete: true }]);
        });
    });
});
