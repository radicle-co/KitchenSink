import { Inject, Injectable } from '@nestjs/common';
import { ACCOUNT_SUSPENDED_CODE, ACCOUNT_SUSPENDED_MESSAGE } from '@kitchensink/clerk-verify';
import { AgeAssuranceDAO } from '@kitchensink/identity-db';

import type { AuthorizerContext } from '../auth/decorators/currentUser.decorator.js';
import { inactiveAccountRefusal } from '../users/domain/accountRefusal.js';
import type { AgeAssurance, RecordAgeAssuranceRequest } from './ageAssurance.schema.js';

/** The DAO operations this service uses, so a test stands in for the DAO without a cast. */
export type AgeAssuranceStore = Pick<AgeAssuranceDAO, 'findWithStatus' | 'recordForActiveUser'>;

/** What a suspended account is told: the suspension code, which the clients read. */
const SUSPENDED_BODY = { code: ACCOUNT_SUSPENDED_CODE, message: ACCOUNT_SUSPENDED_MESSAGE };

/**
 * The signed-in viewer's age assurance (ADR-0116).
 *
 * Both calls decide on the status in the DATABASE, not on the token. A suspended account always gets the suspension
 * code; any other status that is not active, and a missing user, is a closed account.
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
        const status = await this.store.recordForActiveUser(ctx.userId, {
            floorMet: body.floor,
            wordingVersion: body.wordingVersion,
            locale: body.locale,
        });

        if (status !== 'active') {
            throw inactiveAccountRefusal(status, SUSPENDED_BODY);
        }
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

        if (found?.status !== 'active') {
            throw inactiveAccountRefusal(found?.status, SUSPENDED_BODY);
        }

        return { floorMet: found.floorMet };
    }
}
