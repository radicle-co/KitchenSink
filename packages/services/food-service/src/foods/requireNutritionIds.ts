/**
 * The boundary rule of a nutrition batch's `ids` query, shared by the routes that take one.
 *
 * @module
 */
import { apiError } from '../common/apiError.js';
import { canonicalizeNutritionIds, isNutritionIdListError, MAX_NUTRITION_IDS } from './foods.schema.js';

/**
 * The canonical id list of a nutrition request, refused as the published errors say. Pure.
 *
 * Canonicalization matters beyond validation: the URL is the edge's cache key (ADR-0020), so an unsorted or
 * duplicated list is a second entry for the same data, and an uncapped list is an unbounded read.
 *
 * ⚠️ `details` is REQUIRED on both refusals: the published `foodErrorSchema` carries `details.maxNames` and
 * `details.fields`, so a bare message would be a `400` that a client validating food's envelope cannot parse.
 *
 * @param ids - The raw `ids` query value.
 * @returns The canonical id list.
 * @throws (→ 400 `BATCH_TOO_LARGE` / `VALIDATION_FAILED`) when the list is over the cap or empty.
 */
export function requireNutritionIds(ids: string): string[] {
    try {
        return canonicalizeNutritionIds(ids);
    } catch (error) {
        if (isNutritionIdListError(error)) {
            // Mapped onto the EXISTING published codes rather than minting a new one: the error taxonomy is part of
            // the wire contract, and a new member is a schema-package change every client must absorb. Over-cap is the
            // same condition `BATCH_TOO_LARGE` already names for `POST /batch`; an empty list is an ordinary
            // validation failure.
            if (error.message.includes('exceeds')) {
                // The published key is `maxNames` because the code is shared with `POST /batch`; here it caps ids
                // rather than names, and the number is what a caller needs either way.
                throw apiError('BATCH_TOO_LARGE', error.message, { maxNames: MAX_NUTRITION_IDS });
            }

            // The message already leads with the field it rejects, so it IS the rendered entry — restating `'ids'`
            // beside it would be a second copy of the same fact.
            throw apiError('VALIDATION_FAILED', error.message, { fields: [error.message] });
        }

        throw error;
    }
}
