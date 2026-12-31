import { Inject, Injectable } from '@nestjs/common';
import { SettingsDAO, type SettingsPatch } from '@kitchensink/identity-db';

import type { AuthorizerContext } from '../auth/decorators/currentUser.decorator.js';
import { accountClosed } from '../users/domain/accountRefusal.js';
import { resolveSettings } from './domain/resolveSettings.js';
import type { PatchUserSettingsRequest, UserSettings } from './settings.schema.js';

/** The DAO operations this service uses, so a test stands in for the DAO without a cast. */
export type SettingsStore = Pick<SettingsDAO, 'findByUserId' | 'upsertForActiveUser' | 'deleteByUserId'>;

/**
 * The signed-in viewer's settings (ADR-0059).
 *
 * Authentication is the global `AuthMiddleware`, which has already refused a closed or erased account before a
 * request reaches here; the active-user predicate on the write is the second line, for an account closed between
 * that check and this write.
 */
@Injectable()
export class SettingsService {
    constructor(@Inject(SettingsDAO) private readonly store: SettingsStore) {}

    /**
     * Read the viewer's settings. A viewer who never chose any gets the defaults, and nothing is written.
     *
     * @param ctx - The verified caller.
     * @returns The fully resolved settings.
     */
    async getSettings(ctx: AuthorizerContext): Promise<UserSettings> {
        return resolveSettings(await this.store.findByUserId(ctx.userId));
    }

    /**
     * Change the settings the body names; every other setting is left as it is. Last write wins, per column.
     * An empty body writes nothing and answers the current settings.
     *
     * @param ctx - The verified caller.
     * @param body - The settings to change.
     * @returns The fully resolved settings after the change.
     * @throws ForbiddenException `Account is closed` when the user is no longer active, in which case nothing was
     *         written, so personal data is never recreated after an erasure.
     * @sideEffect Inserts or updates the viewer's `settings` row.
     */
    async patchSettings(ctx: AuthorizerContext, body: PatchUserSettingsRequest): Promise<UserSettings> {
        // Only the keys the body names reach the store, so a setting left out is left as it is.
        const patch: SettingsPatch = {
            ...(body.searchShortcut === undefined ? {} : { searchShortcut: body.searchShortcut }),
            ...(body.recipeViewMode === undefined ? {} : { recipeViewMode: body.recipeViewMode }),
        };

        if (Object.keys(patch).length === 0) {
            return this.getSettings(ctx);
        }

        const row = await this.store.upsertForActiveUser(ctx.userId, patch);

        if (row === undefined) {
            throw accountClosed();
        }

        return resolveSettings(row);
    }

    /**
     * Restore every setting to "never chosen" by deleting the viewer's row; the next read answers the defaults.
     * Idempotent: a viewer with no row gets the same answer. Only the caller's own row can be named, because the id
     * comes from the verified context and nothing in the request.
     *
     * No active-user check, unlike a write: a delete cannot recreate personal data after an erasure.
     *
     * @param ctx - The verified caller.
     * @sideEffect Deletes the viewer's `settings` row, if any.
     */
    async resetSettings(ctx: AuthorizerContext): Promise<void> {
        await this.store.deleteByUserId(ctx.userId);
    }
}
