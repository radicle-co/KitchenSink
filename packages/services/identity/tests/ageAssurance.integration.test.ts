/**
 * Integration: `/api/v1/users/me/age-assurance` over real HTTP, with the database mocked (ADR-0116,
 * `docs/CODING_STANDARDS.md` §7.1a).
 *
 * Three layers:
 *
 * 1. The real controller, service and global `ZodValidationPipe` over a stubbed DAO: shapes and `400`s.
 * 2. The real DAO over a mocked `pg`: the statements it sends, and that only an active account is written.
 * 3. The full `AppModule`: no token is a `401`.
 *
 * What none can prove — the lock, the first record that stays, the migrated schema — is the LOCAL e2e tier's job.
 *
 * @module
 */
import 'reflect-metadata';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_PIPE, NestFactory } from '@nestjs/core';
import { Module, type INestApplication } from '@nestjs/common';
import { ZodValidationPipe } from 'nestjs-zod';
import type { NextFunction, Request, Response } from 'express';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { AgeAssuranceDAO, newUserId } from '@kitchensink/identity-db';
import { ageAssuranceSchema } from '@kitchensink/schema-identity';

/** Every statement the mocked driver is given, answered by the test. */
const { query } = vi.hoisted(() => ({
    query: vi.fn<(statement: { readonly text: string }, params?: unknown[]) => Promise<{ rows: unknown[][] }>>(),
}));

vi.mock('pg', () => {
    class Pool {
        query = query;
        connect = (): Promise<{ query: typeof query; release: () => void }> =>
            Promise.resolve({ query, release: () => undefined });
        end = vi.fn();
        on = vi.fn();
    }

    return { default: { Pool } };
});

vi.mock('@aws-sdk/client-sqs', () => ({
    SQSClient: vi.fn(),
    SendMessageCommand: vi.fn(),
}));

import type { BootedServiceApp } from '@kitchensink/service-test-harness';

import { AgeAssuranceController } from '../src/ageAssurance/ageAssurance.controller.js';
import { AgeAssuranceService } from '../src/ageAssurance/ageAssurance.service.js';
import type { AuthorizerContext } from '../src/auth/decorators/currentUser.decorator.js';
import { AGE_REQUEST, REFUSED_AGE_REQUESTS } from './support/ageAssuranceRequests.js';
import { bootIdentityApp } from './support/identityApp.js';

const USER_ID = newUserId();
const PATH = '/api/v1/users/me/age-assurance';

describe('age assurance routes (controller + service + pipe, DAO stubbed)', () => {
    let app: INestApplication;
    let url: string;
    const dao = { findWithStatus: vi.fn(), recordForActiveUser: vi.fn() };

    @Module({
        controllers: [AgeAssuranceController],
        providers: [
            AgeAssuranceService,
            { provide: AgeAssuranceDAO, useValue: dao },
            { provide: APP_PIPE, useValue: new ZodValidationPipe() },
        ],
    })
    // eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a Nest module is its decorator; the class is empty by design.
    class TestAgeAssuranceModule {}

    beforeAll(async () => {
        app = await NestFactory.create(TestAgeAssuranceModule, { logger: false });
        app.use((req: Request & { user?: Partial<AuthorizerContext> }, _res: Response, next: NextFunction) => {
            req.user = { userId: USER_ID };
            next();
        });
        await app.listen(0, '127.0.0.1');
        url = `${await app.getUrl()}${PATH}`;
    });

    afterAll(async () => {
        await app.close();
    });

    beforeEach(() => {
        dao.findWithStatus.mockReset();
        dao.recordForActiveUser.mockReset();
    });

    const post = (body: unknown) =>
        fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

    it('POST answers 204 with no body and records for the caller', async () => {
        dao.recordForActiveUser.mockResolvedValueOnce('active');

        const res = await post(AGE_REQUEST);

        expect(res.status).toBe(204);
        expect(await res.text()).toBe('');
        expect(dao.recordForActiveUser).toHaveBeenCalledWith(USER_ID, {
            floorMet: 16,
            wordingVersion: 'ageConfirm.v1',
            locale: 'de',
        });
    });

    it.each(REFUSED_AGE_REQUESTS)('POST with %s is a 400 and records nothing', async (_label, change) => {
        const res = await post({ ...AGE_REQUEST, ...change });

        expect(res.status).toBe(400);
        expect(dao.recordForActiveUser).not.toHaveBeenCalled();
    });

    it.each([16, null])(
        'GET answers the floor %s, in the published shape and with no other field',
        async (floorMet) => {
            dao.findWithStatus.mockResolvedValueOnce({ status: 'active', floorMet });

            const res = await fetch(url);
            const body: unknown = await res.json();

            expect(res.status).toBe(200);
            expect(body).toEqual({ floorMet });
            expect(ageAssuranceSchema.parse(body)).toEqual({ floorMet });
        },
    );
});

describe('AgeAssuranceDAO over a mocked driver', () => {
    const dao = new AgeAssuranceDAO(drizzle(new pg.Pool()));
    const confirmation = { floorMet: 16, wordingVersion: 'ageConfirm.v1', locale: 'de' };
    const sent = (): string[] => query.mock.calls.map(([statement]) => statement.text);

    const userWithStatus = (status: string | undefined) =>
        query.mockImplementation((statement) =>
            Promise.resolve({
                rows: statement.text.startsWith('select') && status !== undefined ? [[status]] : [],
            }),
        );

    beforeEach(() => {
        query.mockReset();
    });

    it('locks the user row and then inserts, in one transaction, leaving a first record as it is', async () => {
        userWithStatus('active');

        await expect(dao.recordForActiveUser(USER_ID, confirmation)).resolves.toBe('active');

        expect(sent()).toEqual([
            'begin',
            expect.stringMatching(/from "users" where "users"\."id" = \$1 for share$/),
            // `default` for `asserted_at`: the time is the database's, never the service's.
            expect.stringMatching(
                /^insert into "age_assurances" .*values \(\$1, \$2, \$3, default, \$4, \$5\) on conflict \("user_id"\) do nothing$/,
            ),
            'commit',
        ]);
    });

    it.each(['suspended', 'tombstoned', 'erased', undefined])(
        'writes nothing when the status is %s, and answers it',
        async (status) => {
            userWithStatus(status);

            await expect(dao.recordForActiveUser(USER_ID, confirmation)).resolves.toBe(status);

            expect(sent()).toEqual(['begin', expect.stringContaining('for share'), 'commit']);
        },
    );

    it('reads the status and the record in one statement, keeping a user with no record', async () => {
        query.mockResolvedValue({ rows: [['active', null]] });

        await expect(dao.findWithStatus(USER_ID)).resolves.toEqual({ status: 'active', floorMet: null });

        expect(sent()).toEqual([expect.stringContaining('left join "age_assurances"')]);
    });
});

describe('age assurance routes behind the real AuthMiddleware', () => {
    let booted: BootedServiceApp;

    beforeAll(async () => {
        booted = await bootIdentityApp();
    });

    afterAll(async () => {
        await booted.close();
    });

    it.each(['GET', 'POST'])('%s without a token is a 401', async (method) => {
        const res = await fetch(`${booted.baseUrl}${PATH}`, { method });

        expect(res.status).toBe(401);
    });
});
