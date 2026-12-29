import { integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

import { users } from './users.js';
import type { UserId } from '../ulid.js';

/** How a cook's age floor was established. Only `self_attested` is written today. */
export type AgeAssuranceBasis = 'self_attested' | 'payment_verified' | 'operator_reviewed';

/**
 * One row per user: the age floor on record, and the evidence for it (ADR-0116). No birth date and no age.
 *
 * The CHECKs live in the migration that creates the table.
 */
export const ageAssurances = pgTable('age_assurances', {
    userId: text('user_id')
        .$type<UserId>()
        .primaryKey()
        .references(() => users.id, { onDelete: 'cascade' }),
    basis: text('basis').$type<AgeAssuranceBasis>().notNull(),
    floorMet: integer('floor_met').notNull(),
    /** The database's clock, never the client's. */
    assertedAt: timestamp('asserted_at', { withTimezone: true }).notNull().defaultNow(),
    /** The wording the cook saw, for example `ageConfirm.v1`. Required for a self-attestation. */
    wordingVersion: text('wording_version'),
    /** The language the question was shown in. Required for a self-attestation. */
    locale: text('locale'),
});
