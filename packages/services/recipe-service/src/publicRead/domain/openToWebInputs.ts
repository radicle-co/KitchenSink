/**
 * What the open-to-web rule reads. Every input is required, so a caller cannot leave a reading out, and each reading
 * names its own open value: anything else, a value added later included, closes.
 */
import type { ViewableRecipeFields } from '../../recipes/domain/recipeVisibility.js';

/** One yes-or-no reading. `unknown` is closed. */
export type ReadingStatus = 'open' | 'closed' | 'unknown';

/** The moderation reading (rule 8): no restriction, a 016 decision, a hide, or not read. Only `none` is open. */
export type RestrictionReading = 'none' | 'decision' | 'hide' | 'unknown';

/** The readings beyond the recipe row. Their rule numbers are those of `021-FR-002`. */
export interface ContentReadings {
    /**
     * Rule 4: spec 020's answer. ⛔ Never filled from the row's `heldFromReaders`, which is today's real hold
     * (ADR-0105) and is read on the row. If 020 does not fill this, it stays `unknown` and the recipe stays closed.
     */
    readonly hold: ReadingStatus;
    /** Rule 5: spec 016's verdict on the rights, not the rights label itself. */
    readonly rightsLabel: ReadingStatus;
    /** Rule 6: the licence. */
    readonly licence: ReadingStatus;
    /** Rule 8: moderation. */
    readonly restriction: RestrictionReading;
}

/** The recipe row and every reading. */
export interface OpenToWebInput {
    readonly recipe: ViewableRecipeFields & { readonly deletedAt: Date | null };
    readonly readings: ContentReadings;
}

/** The form a signed-out reader gets. */
export type PublicForm = 'full' | 'notAvailable';
