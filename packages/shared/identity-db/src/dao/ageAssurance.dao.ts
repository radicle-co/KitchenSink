import { eq } from 'drizzle-orm';
import type { IdentityWriter } from '../identityWriter.js';

import { ageAssurances } from '../schema/ageAssurances.js';
import { users } from '../schema/users.js';
import type { UserRow } from '../schema/users.js';
import type { UserId } from '../ulid.js';

/** What a cook confirmed, and the evidence for it. */
export interface AgeConfirmation {
    readonly floorMet: number;
    /** The wording the cook saw. */
    readonly wordingVersion: string;
    /** The language the question was shown in. */
    readonly locale: string;
}

/**
 * Data Access Object over the `age_assurances` table (ADR-0116). Both methods answer with the account's status, so the
 * caller decides on what the database says and not on what the token says.
 *
 * @pattern Data Access Object
 */
export class AgeAssuranceDAO {
    constructor(private readonly db: IdentityWriter) {}

    /**
     * Read a user's status and the floor on record, in one statement.
     *
     * @param userId - The app-user ULID.
     * @returns The status and the floor (`null` with no record), or `undefined` when there is no such user.
     */
    async findWithStatus(userId: UserId): Promise<{ status: UserRow['status']; floorMet: number | null } | undefined> {
        const rows = await this.db
            .select({ status: users.status, floorMet: ageAssurances.floorMet })
            .from(users)
            .leftJoin(ageAssurances, eq(ageAssurances.userId, users.id))
            .where(eq(users.id, userId));

        return rows[0];
    }

    /**
     * Record a self-attestation for an ACTIVE user. The first record stays.
     *
     * ⛔ ONE transaction, and the user row is read `FOR SHARE` first. An erasure updates that row before it deletes
     * the others, so it waits for this write and then deletes it, or this read waits for the erasure and sees
     * `erased`. Without the lock, or without the transaction, a record can outlive an erased account. The foreign
     * key's own lock is too weak to hold an erasure back.
     *
     * @param userId - The app-user ULID.
     * @param confirmation - What the cook confirmed.
     * @returns The status that was read, or `undefined` when there is no such user. Only `active` wrote anything.
     * @sideEffect Inserts at most one `age_assurances` row.
     */
    async recordForActiveUser(userId: UserId, confirmation: AgeConfirmation): Promise<UserRow['status'] | undefined> {
        return this.db.transaction(async (tx) => {
            const [user] = await tx
                .select({ status: users.status })
                .from(users)
                .where(eq(users.id, userId))
                .for('share');

            if (user?.status === 'active') {
                await tx
                    .insert(ageAssurances)
                    .values({ userId, basis: 'self_attested', ...confirmation })
                    .onConflictDoNothing({ target: ageAssurances.userId });
            }

            return user?.status;
        });
    }
}
