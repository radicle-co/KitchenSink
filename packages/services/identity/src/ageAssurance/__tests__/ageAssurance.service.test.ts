import { ForbiddenException } from '@nestjs/common';
import { ACCOUNT_SUSPENDED_CODE, ACCOUNT_SUSPENDED_MESSAGE } from '@kitchensink/clerk-verify';
import { describe, expect, it, vi } from 'vitest';

import type { AuthorizerContext } from '../../auth/decorators/currentUser.decorator.js';
import type { UserId } from '../../types/index.js';
import { AgeAssuranceService, type AgeAssuranceStore } from '../ageAssurance.service.js';

const ctx = { userId: '01HZZAGEUSER00000000000000' as UserId } as AuthorizerContext;
const body = { floor: 16, wordingVersion: 'ageConfirm.v1', locale: 'de' } as const;

type Found = Awaited<ReturnType<AgeAssuranceStore['findWithStatus']>>;
type Status = NonNullable<Found>['status'];

function build(found: Found) {
    const dao = {
        findWithStatus: vi.fn<AgeAssuranceStore['findWithStatus']>().mockResolvedValue(found),
        recordForActiveUser: vi.fn<AgeAssuranceStore['recordForActiveUser']>().mockResolvedValue(found?.status),
    } satisfies AgeAssuranceStore;

    return { dao, service: new AgeAssuranceService(dao) };
}

/** The answer a refused call carries, or `undefined` when the call was not refused with a `403`. */
async function refusal(call: Promise<unknown>): Promise<unknown> {
    const error = await call.then(
        () => undefined,
        (reason: unknown) => reason,
    );

    return error instanceof ForbiddenException ? error.getResponse() : undefined;
}

const calls = [
    ['recordAgeAssurance', (service: AgeAssuranceService) => service.recordAgeAssurance(ctx, body)],
    ['getAgeAssurance', (service: AgeAssuranceService) => service.getAgeAssurance(ctx)],
] as const;

describe.each(calls)('AgeAssuranceService.%s refuses an account that is not active', (_name, call) => {
    it('answers a suspended account with the suspension code', async () => {
        const { service } = build({ status: 'suspended', floorMet: 16 });

        await expect(refusal(call(service))).resolves.toEqual({
            code: ACCOUNT_SUSPENDED_CODE,
            message: ACCOUNT_SUSPENDED_MESSAGE,
        });
    });

    it.each<Status>(['tombstoned', 'erased'])('answers a %s account as closed', async (status) => {
        const { service } = build({ status, floorMet: null });

        await expect(refusal(call(service))).resolves.toMatchObject({ message: 'Account is closed' });
    });

    it('answers an account with no user row as closed', async () => {
        const { service } = build(undefined);

        await expect(refusal(call(service))).resolves.toMatchObject({ message: 'Account is closed' });
    });
});

describe('AgeAssuranceService for an active account', () => {
    it.each([16, 13, null])('passes the floor on record on as it is: %s', async (floorMet) => {
        const { dao, service } = build({ status: 'active', floorMet });

        await expect(service.getAgeAssurance(ctx)).resolves.toEqual({ floorMet });
        expect(dao.findWithStatus).toHaveBeenCalledWith(ctx.userId);
    });

    it("records what the body says, for the caller's own id", async () => {
        const { dao, service } = build({ status: 'active', floorMet: null });

        await expect(service.recordAgeAssurance(ctx, body)).resolves.toBeUndefined();
        expect(dao.recordForActiveUser).toHaveBeenCalledWith(ctx.userId, {
            floorMet: 16,
            wordingVersion: 'ageConfirm.v1',
            locale: 'de',
        });
    });
});
