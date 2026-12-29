/**
 * Unit tests for the shared identity-erasure primitive (CR-002 / U4b). This is the ONE authoritative
 * representation of "reduce an identity row to the erased field-scrub + append the R8 audit row, in one
 * transaction" — consumed by BOTH the 12-month tombstone-sweep (`triggerSource: 'sweep'`) and the
 * `user.deleted`-webhook full erasure (`triggerSource: 'admin'`). The tests pin the erased column set, the
 * companion-row purge, the audit row's trigger source/actor, and the single-transaction guarantee.
 */
import { getTableName, type SQL, type Table } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, it, expect } from 'vitest';

import { eraseIdentityRow } from '../eraseIdentityRow.js';
import { newUserId } from '../ulid.js';

/** A drizzle-shaped mock tx recording the update set, deleted tables, and audit rows. */
function buildMockDb(updatedRows: Array<{ id: string }> = [{ id: 'u' }]) {
    const userWheres: SQL[] = [];
    const userSets: Array<Record<string, unknown>> = [];
    const deletedTables: string[] = [];
    const auditRows: Array<Record<string, unknown>> = [];
    let transactions = 0;

    const tx = {
        update: () => ({
            set: (value: Record<string, unknown>) => {
                userSets.push(value);

                return {
                    where: (predicate: SQL) => {
                        userWheres.push(predicate);

                        return { returning: () => Promise.resolve(updatedRows) };
                    },
                };
            },
        }),
        delete: (table: Table) => {
            deletedTables.push(getTableName(table));

            return { where: () => Promise.resolve() };
        },
        insert: () => ({
            values: (value: Record<string, unknown>) => {
                auditRows.push(value);

                return Promise.resolve();
            },
        }),
    };

    const db = {
        transaction: (cb: (t: typeof tx) => unknown) => {
            transactions += 1;

            return cb(tx);
        },
    };

    return { db, userSets, userWheres, deletedTables, auditRows, transactionCount: () => transactions };
}

describe('eraseIdentityRow', () => {
    it('applies the erased field-scrub, purges companion rows, and appends the audit row in ONE transaction', async () => {
        const { db, userSets, deletedTables, auditRows, transactionCount } = buildMockDb();
        const now = new Date('2026-07-26T00:00:00.000Z');
        const userId = newUserId();

        await eraseIdentityRow(
            db as never,
            { userId, triggerSource: 'admin', actor: 'clerk-webhook', providerDeletedAt: null },
            now,
        );

        expect(transactionCount()).toBe(1);
        // Erased scrub: name + picture destroyed, email → ULID placeholder, status erased.
        expect(userSets[0]).toMatchObject({ status: 'erased', name: null, picture: null });
        expect(userSets[0]!.email).toContain('@erased.invalid');
        expect(userSets[0]!.updatedAt).toBe(now);
        // Companion rows (accounts, profiles), the user's settings (ADR-0059) and the age record (ADR-0116), which
        // are personal data, are purged on erasure.
        expect([...deletedTables].sort((a, b) => a.localeCompare(b))).toEqual([
            'accounts',
            'age_assurances',
            'profiles',
            'settings',
        ]);
        // R8 audit row carries the caller's trigger source + actor.
        expect(auditRows[0]).toMatchObject({
            userId,
            event: 'erasure',
            triggerSource: 'admin',
            actor: 'clerk-webhook',
            occurredAt: now,
        });
    });

    it('records the sweep trigger source with a null actor for the automated path', async () => {
        const { db, auditRows } = buildMockDb();

        const userId = newUserId();

        await eraseIdentityRow(
            db as never,
            { userId, triggerSource: 'sweep', actor: null, providerDeletedAt: null },
            new Date(),
        );

        expect(auditRows[0]).toMatchObject({ userId, triggerSource: 'sweep', actor: null });
    });

    it.each([
        ['an instant when the caller already deleted the provider account', new Date('2026-10-01T00:00:00.000Z')],
        ['null when the provider deletion is still owed', null],
    ])('writes %s in the SAME update as the scrub (P1 #5)', async (_label, providerDeletedAt) => {
        const { db, userSets } = buildMockDb();

        await eraseIdentityRow(
            db as never,
            { userId: newUserId(), triggerSource: 'user', actor: null, providerDeletedAt },
            new Date(),
        );

        expect(userSets).toHaveLength(1);
        expect(userSets[0]).toHaveProperty('providerDeletedAt', providerDeletedAt);
        expect(userSets[0]).toMatchObject({ status: 'erased' });
    });

    // A status change reads, checks, then writes. The expected prior status goes in the WHERE, so a row another
    // path moved in between (a reactivated tombstone, say) is left alone instead of erased.
    describe('with an expected prior status', () => {
        it('puts the status in the WHERE and reports the erasure', async () => {
            const { db, userWheres } = buildMockDb();

            const erased = await eraseIdentityRow(
                db as never,
                {
                    userId: newUserId(),
                    triggerSource: 'sweep',
                    actor: null,
                    providerDeletedAt: null,
                    expectedStatus: 'tombstoned',
                },
                new Date(),
            );

            const { sql, params } = new PgDialect().sqlToQuery(userWheres[0]!);
            expect(erased).toBe(true);
            expect(sql).toContain('"status" =');
            expect(params).toContain('tombstoned');
        });

        it('changes nothing and says so when no row matches the expected status', async () => {
            const { db, deletedTables, auditRows } = buildMockDb([]);

            const erased = await eraseIdentityRow(
                db as never,
                {
                    userId: newUserId(),
                    triggerSource: 'sweep',
                    actor: null,
                    providerDeletedAt: null,
                    expectedStatus: 'tombstoned',
                },
                new Date(),
            );

            expect(erased).toBe(false);
            expect(deletedTables).toEqual([]);
            expect(auditRows).toEqual([]);
        });
    });
});
