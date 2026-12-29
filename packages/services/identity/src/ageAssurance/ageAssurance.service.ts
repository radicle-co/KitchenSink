import type { AuthorizerContext } from '../auth/decorators/currentUser.decorator.js';
import type { AgeAssurance, RecordAgeAssuranceRequest } from './ageAssurance.schema.js';
import type { UserRow } from '@kitchensink/identity-db';

export interface AgeAssuranceStore {
    findWithStatus(userId: string): Promise<{ status: UserRow['status']; floorMet: number | null } | undefined>;
    recordForActiveUser(
        userId: string,
        confirmation: { floorMet: number; wordingVersion: string; locale: string },
    ): Promise<UserRow['status'] | undefined>;
}

export class AgeAssuranceService {
    constructor(private readonly store: AgeAssuranceStore) {}

    recordAgeAssurance(_ctx: AuthorizerContext, _body: RecordAgeAssuranceRequest): Promise<void> {
        return Promise.reject(new Error(`not built: ${typeof this.store}`));
    }

    getAgeAssurance(_ctx: AuthorizerContext): Promise<AgeAssurance> {
        return Promise.reject(new Error(`not built: ${typeof this.store}`));
    }
}
