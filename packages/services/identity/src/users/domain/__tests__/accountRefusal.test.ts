/**
 * What each caller answers for each account status, as literal bodies. A change here is a change on the wire.
 */
import { HttpException } from '@nestjs/common';
import { AccountDAO, newUserId, UserDAO, type UserRow } from '@kitchensink/identity-db';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AgeAssuranceService, type AgeAssuranceStore } from '../../../ageAssurance/ageAssurance.service.js';
import type { AuthorizerContext } from '../../../auth/decorators/currentUser.decorator.js';
import { ResolveUserService } from '../../resolveUser.js';

/** The HTTP status and body of the refusal, or `undefined` when the call was not refused with `403` or `404`. */
async function refusal(call: Promise<unknown>): Promise<unknown> {
    const error = await call.then(
        () => undefined,
        (reason: unknown) => reason,
    );

    return error instanceof HttpException && [403, 404].includes(error.getStatus()) ? error.getResponse() : undefined;
}

const forbidden = (message: string): object => ({ message, error: 'Forbidden', statusCode: 403 });

const RESOLVE_SUSPENDED = forbidden('User is suspended');
const AGE_SUSPENDED = { code: 'ACCOUNT_SUSPENDED', message: 'Account is suspended' };
const CLOSED = forbidden('Account is closed');
const NO_USER = { message: 'User not found', error: 'Not Found', statusCode: 404 };

type Status = UserRow['status'] | undefined;

const ROW: UserRow = {
    id: newUserId(),
    identityId: 'sub_cook',
    email: 'cook@example.com',
    name: null,
    picture: null,
    status: 'active',
    createdAt: new Date(0),
    updatedAt: new Date(0),
    deletedAt: null,
    externalIdSyncedAt: null,
    reconciledAt: null,
    statusVersion: 1,
    statusAppliedVersion: 1,
    providerDeletedAt: null,
};

describe.each<[Status, object | undefined, object | undefined]>([
    ['active', undefined, undefined],
    ['suspended', RESOLVE_SUSPENDED, AGE_SUSPENDED],
    ['tombstoned', CLOSED, CLOSED],
    ['erased', CLOSED, CLOSED],
    [undefined, NO_USER, CLOSED],
])('an account with status %s', (status, resolveAnswer, ageAnswer) => {
    const userId = newUserId();

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('gets this answer from resolveUser', async () => {
        vi.spyOn(UserDAO.prototype, 'findById').mockResolvedValue(
            status === undefined ? undefined : { ...ROW, id: userId, status },
        );
        vi.spyOn(AccountDAO.prototype, 'findByUserId').mockResolvedValue(undefined);

        await expect(refusal(new ResolveUserService(drizzle.mock()).resolveUser(userId))).resolves.toEqual(
            resolveAnswer,
        );
    });

    it('gets this answer from both age routes', async () => {
        const store: AgeAssuranceStore = {
            findWithStatus: () => Promise.resolve(status === undefined ? undefined : { status, floorMet: null }),
            recordForActiveUser: () => Promise.resolve(status),
        };
        const service = new AgeAssuranceService(store);
        const ctx = { userId } satisfies Partial<AuthorizerContext> as AuthorizerContext;

        await expect(refusal(service.getAgeAssurance(ctx))).resolves.toEqual(ageAnswer);
        await expect(
            refusal(service.recordAgeAssurance(ctx, { floor: 16, wordingVersion: 'ageConfirm.v1', locale: 'de' })),
        ).resolves.toEqual(ageAnswer);
    });
});
