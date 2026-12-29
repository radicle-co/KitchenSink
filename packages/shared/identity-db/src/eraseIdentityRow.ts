/**
 * The shared identity-erasure primitive (CR-002 / U4b) — the ONE authoritative representation of the
 * "erase this identity row" transaction, so the paths that erase an identity cannot drift.
 *
 * It lives HERE, in the shared persistence package, rather than inside one service, because there are now
 * THREE callers in TWO deployables: the 12-month tombstone-sweep and the `user.deleted`-webhook full
 * erasure (identity-webhooks Lambdas), and the user's own "erase my data" request (the identity service,
 * plan U2). A second copy would be a second definition of what "erased" means — and the one thing every
 * caller must agree on is exactly that, since GDPR compliance is the difference between the field-scrub
 * being complete and being nearly complete.
 *
 * It applies the erased field-scrub ({@link computeProfileScrub}('erasure') → `{id}` only: name/picture
 * destroyed, email → a ULID-keyed placeholder, `status='erased'`), purges the companion `accounts`/
 * `profiles`/`settings`/`age_assurances` rows, and appends the append-only R8 `lifecycle_events` audit row — all
 * in ONE transaction, so a partial failure never leaves the row half-erased or the audit missing. The row itself is NEVER
 * hard-deleted (R1) and its `identityId` is left intact (so it stays resolvable).
 *
 * Setting `status='erased'` is also what makes the R10 anti-resurrection guard cover a webhook-erased user:
 * `provisionCompleteUser`'s conflict CASE and the nightly reconciliation both key on
 * `status IN ('tombstoned','erased')`, so an `active`+soft-deleted row (the OLD legacy purge) was NOT
 * protected — an erased one is.
 */
import { and, eq } from 'drizzle-orm';
import type { IdentityWriter } from './identityWriter.js';
import type { UserId } from './ulid.js';

import { accounts } from './schema/accounts.js';
import { ageAssurances } from './schema/ageAssurances.js';
import { lifecycleEvents } from './schema/lifecycleEvents.js';
import { profiles } from './schema/profiles.js';
import { settings } from './schema/settings.js';
import { users } from './schema/users.js';
import type { LifecycleTriggerSource } from './schema/lifecycleEvents.js';
import { computeProfileScrub } from '@kitchensink/identity-core';

/** The inputs to {@link eraseIdentityRow}. */
export interface EraseIdentityInput {
    /** The app-user ULID (identity `users.id`) to erase. */
    readonly userId: UserId;
    /** The R8 audit trigger source — `'sweep'` (12-month auto-erasure) or `'admin'` (webhook/dashboard). */
    readonly triggerSource: LifecycleTriggerSource;
    /** The R8 audit actor label (e.g. the webhook name), or `null` for an unattributed automated sweep. */
    readonly actor: string | null;
    /**
     * When the identity provider's account was confirmed deleted, or `null` if that deletion is still owed.
     *
     * REQUIRED, with no default, so every caller decides: the tombstone sweep deletes at Clerk first and passes
     * the instant; the user's own erasure request cannot (the identity service holds no Clerk secret) and passes
     * `null`, leaving the deletion worker to confirm it. Written in the same UPDATE as the scrub, so a row is never
     * observable as erased with a confirmation that was decided later.
     */
    readonly providerDeletedAt: Date | null;
    /**
     * The status the caller read before deciding to erase. When given it goes in the UPDATE's WHERE, so a row another
     * path moved since the read (an admin reactivation, say) is left alone. Omit it for an erasure that is valid from
     * any state (the user's own request, the `user.deleted` webhook).
     */
    readonly expectedStatus?: typeof users.$inferSelect.status;
}

/**
 * Erase one identity row: erased field-scrub + companion-row purge + R8 audit, in a single transaction.
 * Idempotent — re-running it against an already-erased row re-writes the same terminal columns and (by
 * design of the append-only audit) appends another audit row; callers that must avoid a duplicate audit
 * entry should gate on the row's current `status` before calling.
 *
 * ## Why the handle is `PgDatabase`, not one concrete driver
 *
 * This used to be typed `PostgresJsDatabase` while every production caller holds a `NodePgDatabase` (the
 * `pg` Pool), so each call site carried an `as unknown as` cast — and the integration suite reproduced the
 * cast deliberately "rather than fixing the mismatch here", recording it as reported-separately. With a
 * third caller arriving (the identity service, plan U2) that would have been a third cast, and a cast that
 * appears at every call site is not a call-site problem: the signature was simply too narrow. Both drivers
 * are `PgDatabase`s, and this function uses nothing driver-specific — only `transaction`/`update`/`delete`/
 * `insert` — so it is generic over the query-result kind and every caller now passes its own handle
 * directly. No casts remain anywhere.
 *
 * @param db - Any Postgres Drizzle handle (`node-postgres` or `postgres-js`).
 * @param input - The target user, trigger source, actor, and the provider-deletion confirmation (or `null`).
 * @param now - The transaction instant (stamped on `updatedAt` and `occurredAt`).
 * @returns `true` when the row was erased; `false` when `expectedStatus` was given and the row no longer had it,
 * in which case nothing was changed.
 * @sideEffect Updates the `users` row, deletes the `accounts`/`profiles`/`settings`/`age_assurances` rows, inserts a
 * `lifecycle_events` row.
 */
export async function eraseIdentityRow(db: IdentityWriter, input: EraseIdentityInput, now: Date): Promise<boolean> {
    const directive = computeProfileScrub('erasure', input.userId);

    return db.transaction(async (tx) => {
        const updated = await tx
            .update(users)
            .set({ ...directive.userColumns, updatedAt: now, providerDeletedAt: input.providerDeletedAt })
            .where(
                input.expectedStatus === undefined
                    ? eq(users.id, input.userId)
                    : and(eq(users.id, input.userId), eq(users.status, input.expectedStatus)),
            )
            .returning({ id: users.id });

        if (updated.length === 0) {
            return false;
        }

        if (directive.purgeCompanionRows) {
            await tx.delete(accounts).where(eq(accounts.userId, input.userId));
            await tx.delete(profiles).where(eq(profiles.userId, input.userId));
            // ADR-0059: a user's settings are personal data. Closure keeps the row; erasure is the only deletion.
            await tx.delete(settings).where(eq(settings.userId, input.userId));
            // ADR-0116: the age record is personal data, kept on closure like the settings.
            await tx.delete(ageAssurances).where(eq(ageAssurances.userId, input.userId));
        }

        await tx.insert(lifecycleEvents).values({
            userId: input.userId,
            event: 'erasure',
            triggerSource: input.triggerSource,
            actor: input.actor,
            occurredAt: now,
        });

        return true;
    });
}
