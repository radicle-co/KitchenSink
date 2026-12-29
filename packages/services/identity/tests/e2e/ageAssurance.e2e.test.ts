/**
 * `/api/v1/users/me/age-assurance` through the app over a real database (ADR-0116). The cook is named by the dev
 * bypass, which looks at no status, so a closed account reaches the route too.
 *
 * ⛔ WHY THIS TIER. The first record that stays, the status read from the database, the lock between a confirmation and
 * an erasure, and the grants are all properties of Postgres. A mocked database answers whatever it is told.
 *
 * The lock rows hold one side open in a transaction of the test and wait until Postgres says who blocks whom, so
 * the order is a fact and not a matter of timing.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { inspect } from 'node:util';
import pg from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';

import { eraseIdentityRow, UserDAO } from '@kitchensink/identity-db';
import { createServiceLogger } from '@kitchensink/service-logging';
import type { BootedServiceApp } from '@kitchensink/service-test-harness';

import type { UserId } from '../../src/types/index.js';
import { AGE_REQUEST } from '../support/ageAssuranceRequests.js';
import { bootIdentityApp } from '../support/identityApp.js';
import { identityDb } from '../support/roleDb.js';

const roleDb = identityDb();
const DEV_USER = 'IDENTITY_DEV_AUTH_USER_ID';

/** A stored record, with its time as text so two reads compare exactly. */
interface StoredRecord {
    readonly basis: string;
    readonly floor_met: number;
    readonly wording_version: string;
    readonly locale: string;
    readonly asserted_at: string;
}

const HELD_INSERT = `INSERT INTO age_assurances (user_id, basis, floor_met, wording_version, locale)
                     VALUES ($1, 'self_attested', 16, 'ageConfirm.v1', 'de')`;

describe('age assurance routes (real Postgres)', () => {
    let pool: pg.Pool;
    let db: NodePgDatabase<Record<string, never>>;
    let booted: BootedServiceApp;
    let previousDevUser: string | undefined;
    let cook: UserId;

    beforeAll(async () => {
        previousDevUser = process.env[DEV_USER];
        pool = new pg.Pool({ connectionString: roleDb.appUrl });
        db = drizzle(pool);
        booted = await bootIdentityApp({ databaseUrl: roleDb.appUrl, devAuthUserId: 'set-for-each-request' });
    });

    afterAll(async () => {
        await booted?.close();
        await pool?.end();

        if (previousDevUser === undefined) {
            delete process.env[DEV_USER];
        } else {
            process.env[DEV_USER] = previousDevUser;
        }
    });

    beforeEach(async () => {
        await roleDb.truncate();
        cook = await provisionUser('sub_cook');
    });

    async function provisionUser(identityId: string): Promise<UserId> {
        const user = await new UserDAO(db).upsertByIdentityId({
            identityId,
            email: `${identityId}@example.com`,
            name: 'A Cook',
        });

        return user.id;
    }

    /** Call a route of the app as `userId`. The bypass reads the variable on each request. */
    function call(userId: UserId, method: string, path: string, body?: unknown): Promise<Response> {
        process.env[DEV_USER] = userId;

        return fetch(`${booted.baseUrl}${path}`, {
            method,
            headers: { 'content-type': 'application/json' },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
    }

    const confirm = (userId: UserId = cook, locale = 'de'): Promise<Response> =>
        call(userId, 'POST', '/api/v1/users/me/age-assurance', { ...AGE_REQUEST, locale });
    const read = (userId: UserId = cook): Promise<Response> => call(userId, 'GET', '/api/v1/users/me/age-assurance');

    async function records(userId: UserId = cook): Promise<StoredRecord[]> {
        const { rows } = await pool.query<StoredRecord>(
            `SELECT basis, floor_met, wording_version, locale, asserted_at::text AS asserted_at
               FROM age_assurances WHERE user_id = $1`,
            [userId],
        );

        return rows;
    }

    async function setStatus(status: string): Promise<void> {
        await pool.query('UPDATE users SET status = $1 WHERE id = $2', [status, cook]);
    }

    async function backendPid(client: pg.PoolClient): Promise<number> {
        const { rows } = await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');

        return rows[0]?.pid ?? 0;
    }

    /** The backend that waits on a lock `blocker` holds, once there is one. */
    function waiterOn(blocker: number): Promise<number> {
        return vi.waitFor(
            async () => {
                const { rows } = await pool.query<{ pid: number }>(
                    `SELECT pid FROM pg_stat_activity
                      WHERE wait_event_type = 'Lock' AND $1::int = ANY (pg_blocking_pids(pid))`,
                    [blocker],
                );

                if (rows[0] === undefined) {
                    throw new Error('nothing waits on the lock yet');
                }

                return rows[0].pid;
            },
            { timeout: 5_000 },
        );
    }

    const erase = (handle: Parameters<typeof eraseIdentityRow>[0]): Promise<boolean> =>
        eraseIdentityRow(
            handle,
            { userId: cook, triggerSource: 'user', actor: null, providerDeletedAt: null },
            new Date(),
        );

    describe('the record', () => {
        it('is written once with what the cook confirmed (AE1)', async () => {
            expect((await confirm()).status).toBe(204);

            expect(await records()).toEqual([
                {
                    basis: 'self_attested',
                    floor_met: 16,
                    wording_version: 'ageConfirm.v1',
                    locale: 'de',
                    asserted_at: expect.any(String),
                },
            ]);
        });

        it('stays as first written on a second call, also in another language (AE2)', async () => {
            await confirm();
            const first = await records();

            expect((await confirm()).status).toBe(204);
            expect((await confirm(cook, 'en')).status).toBe(204);

            expect(await records()).toEqual(first);
        });

        it.each([
            ['commits', 'COMMIT', 'de'],
            ['rolls back', 'ROLLBACK', 'en'],
        ])('is one record when a first write is open and then %s (AE2)', async (_label, end, locale) => {
            const holder = await pool.connect();

            try {
                const holderPid = await backendPid(holder);
                await holder.query('BEGIN');
                await holder.query(HELD_INSERT, [cook]);
                const second = confirm(cook, 'en');
                await waiterOn(holderPid);
                await holder.query(end);

                expect((await second).status).toBe(204);
                expect(await records()).toMatchObject([{ locale }]);
            } finally {
                holder.release(true);
            }
        });

        it('is read as the floor on record, and as null by another cook (AE5, AE7)', async () => {
            const other = await provisionUser('sub_other');
            await confirm();

            expect(await (await read()).json()).toEqual({ floorMet: 16 });
            expect(await (await read(other)).json()).toEqual({ floorMet: null });
        });

        it.each([13, 14])('is read as %i when that floor is on record (AE7)', async (floorMet) => {
            await pool.query(
                `INSERT INTO age_assurances (user_id, basis, floor_met) VALUES ($1, 'operator_reviewed', $2)`,
                [cook, floorMet],
            );

            expect(await (await read()).json()).toEqual({ floorMet });
        });

        it('stays when the cook resets the settings (AE10)', async () => {
            await confirm();

            expect((await call(cook, 'DELETE', '/api/v1/users/me/settings')).status).toBe(204);

            expect(await records()).toHaveLength(1);
        });
    });

    describe('an account that is not active (AE4)', () => {
        const suspension = { code: 'ACCOUNT_SUSPENDED' };
        const closed = { message: 'Account is closed' };

        it.each([
            ['suspended', suspension],
            ['tombstoned', closed],
        ])('refuses the write and the read of a %s account, and writes nothing', async (status, body) => {
            await setStatus(status);

            for (const response of [await confirm(), await read()]) {
                expect(response.status).toBe(403);
                expect(await response.json()).toMatchObject(body);
            }

            expect(await records()).toEqual([]);
        });

        it('refuses a suspended cook who has a record, for the write and the read', async () => {
            await confirm();
            await setStatus('suspended');

            for (const response of [await confirm(), await read()]) {
                expect(response.status).toBe(403);
                expect(await response.json()).toMatchObject(suspension);
            }
        });
    });

    describe('erasure and closure (AE6)', () => {
        it('(a) makes a confirmation wait for an open erasure, which then refuses it', async () => {
            let release: () => void = () => undefined;
            const released = new Promise<void>((resolve) => {
                release = resolve;
            });
            let erasurePid: (pid: number) => void = () => undefined;
            const erasing = new Promise<number>((resolve) => {
                erasurePid = resolve;
            });
            const holder = await pool.connect();

            try {
                const holderDb = drizzle(holder);
                const erasure = holderDb.transaction(async (tx) => {
                    await erase(tx);
                    erasurePid(await backendPid(holder));
                    await released;
                });
                const blocker = await erasing;
                const answer = confirm();
                const first = await Promise.race([
                    waiterOn(blocker).then(() => 'blocked'),
                    answer.then(() => 'answered'),
                ]);
                release();
                await erasure;

                expect(first).toBe('blocked');
                expect((await answer).status).toBe(403);
                expect(await records()).toEqual([]);
            } finally {
                release();
                holder.release(true);
            }
        });

        it('(b) makes an erasure wait for an open confirmation and then delete its record', async () => {
            const holder = await pool.connect();
            const eraser = await pool.connect();

            try {
                const holderPid = await backendPid(holder);
                const eraserPid = await backendPid(eraser);
                await holder.query('BEGIN');
                await holder.query(HELD_INSERT, [cook]);
                const answer = confirm();
                const confirmPid = await waiterOn(holderPid);
                const erasure = erase(drizzle(eraser));
                const first = await Promise.race([
                    vi.waitFor(
                        async () => {
                            const { rows } = await pool.query<{ blocked: boolean }>(
                                'SELECT $1::int = ANY (pg_blocking_pids($2)) AS blocked',
                                [confirmPid, eraserPid],
                            );
                            expect(rows).toEqual([{ blocked: true }]);

                            return 'blocked';
                        },
                        { timeout: 5_000 },
                    ),
                    erasure.then(() => 'ended'),
                ]);
                await holder.query('ROLLBACK');

                expect((await answer).status).toBe(204);
                await erasure;
                expect(first).toBe('blocked');
                expect(await records()).toEqual([]);
            } finally {
                holder.release(true);
                eraser.release(true);
            }
        });

        it('(c) keeps the record of a closed account until the account is erased', async () => {
            await confirm();
            await setStatus('tombstoned');

            expect(await records()).toHaveLength(1);

            await setStatus('active');
            expect(await (await read()).json()).toEqual({ floorMet: 16 });

            await setStatus('tombstoned');
            await eraseIdentityRow(
                db,
                {
                    userId: cook,
                    triggerSource: 'sweep',
                    actor: null,
                    providerDeletedAt: null,
                    expectedStatus: 'tombstoned',
                },
                new Date(),
            );

            expect(await records()).toEqual([]);
        });
    });

    describe('the log (AE9)', () => {
        it('holds neither the wording nor the language after an answer of each kind', async () => {
            const lines: string[] = [];
            const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
                vi.spyOn(console, method).mockImplementation((...parts: unknown[]) => {
                    lines.push(parts.map((part) => inspect(part, { depth: null })).join(' '));
                }),
            );
            const streamSpies = [process.stdout, process.stderr].map((stream) =>
                vi.spyOn(stream, 'write').mockImplementation((chunk: unknown) => {
                    lines.push(String(chunk));

                    return true;
                }),
            );

            try {
                const other = await provisionUser('sub_log');
                await pool.query(`UPDATE users SET status = 'suspended' WHERE id = $1`, [other]);
                expect((await confirm(cook, 'zh-Hant-TW')).status).toBe(204);
                expect(
                    (
                        await call(cook, 'POST', '/api/v1/users/me/age-assurance', {
                            ...AGE_REQUEST,
                            wordingVersion: 'ageConfirm.v2',
                            locale: 'zh-Hant-TW',
                        })
                    ).status,
                ).toBe(400);
                expect((await confirm(other, 'zh-Hant-TW')).status).toBe(403);
                // The control: a line the collector must see, so an empty log cannot pass.
                createServiceLogger('control').log('control-line');
                console.error(new Error('control-error'));
                process.stderr.write('control-stream');
            } finally {
                [...spies, ...streamSpies].forEach((spy) => spy.mockRestore());
            }

            const written = lines.join('\n');

            expect(written).toContain('control-line');
            expect(written).toContain('control-error');
            expect(written).toContain('control-stream');
            expect(written).not.toContain('ageConfirm');
            expect(written).not.toContain('zh-Hant-TW');
        });
    });
});
