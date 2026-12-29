import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { ACCOUNT_SUSPENDED_CODE, ACCOUNT_SUSPENDED_MESSAGE } from '@kitchensink/clerk-verify';
import { AgeAssuranceDAO, type UserRow } from '@kitchensink/identity-db';

import type { AuthorizerContext } from '../auth/decorators/currentUser.decorator.js';
import type { AgeAssurance, RecordAgeAssuranceRequest } from './ageAssurance.schema.js';

/** The DAO operations this service uses, so a test stands in for the DAO without a cast. */
export type AgeAssuranceStore = Pick<AgeAssuranceDAO, 'findWithStatus' | 'recordForActiveUser'>;

/**
 * Refuse every account that is not active. A suspended account always gets the suspension code; any other status, and
 * a missing user, is a closed account.
 *
 * @param status - The account's status as the database has it, `undefined` for no user.
 * @throws ForbiddenException when the status is not `active`.
 */
function assertActive(status: UserRow['status'] | undefined): void {
    if (status === 'suspended') {
        throw new ForbiddenException({ code: ACCOUNT_SUSPENDED_CODE, message: ACCOUNT_SUSPENDED_MESSAGE });
    }

    if (status !== 'active') {
        throw new ForbiddenException('Account is closed');
    }
}

/**
 * The signed-in viewer's age assurance (ADR-0116).
 *
 * Both calls decide on the status in the DATABASE: a token signed before a suspension carries no mark, and the
 * middleware refuses only closed and erased accounts.
 */
@Injectable()
export class AgeAssuranceService {
    constructor(@Inject(AgeAssuranceDAO) private readonly store: AgeAssuranceStore) {}

    /**
     * Record the viewer's confirmation. A second call answers the same and changes nothing.
     *
     * @param ctx - The verified caller.
     * @param body - What the cook confirmed.
     * @throws ForbiddenException when the account is not active, in which case nothing was written.
     * @sideEffect Inserts at most one `age_assurances` row.
     */
    async recordAgeAssurance(ctx: AuthorizerContext, body: RecordAgeAssuranceRequest): Promise<void> {
        assertActive(
            await this.store.recordForActiveUser(ctx.userId, {
                floorMet: body.floor,
                wordingVersion: body.wordingVersion,
                locale: body.locale,
            }),
        );
    }

    /**
     * Read the floor on record.
     *
     * @param ctx - The verified caller.
     * @returns The floor, or `null` with no record.
     * @throws ForbiddenException when the account is not active.
     */
    async getAgeAssurance(ctx: AuthorizerContext): Promise<AgeAssurance> {
        const found = await this.store.findWithStatus(ctx.userId);
        assertActive(found?.status);

        return { floorMet: found?.floorMet ?? null };
    }
}
