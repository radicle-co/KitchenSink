/**
 * The signed age claim (003B-FR-016).
 *
 * The claim holds the age limit that the cook confirmed, NOT the cook's age. There is one limit, so only that exact
 * value reads as met: a cook of 18 who confirms gets 16 too.
 *
 * @pattern Parser — parse-don't-validate at the token boundary
 */

/** The `public_metadata` key the confirmed limit lives under. */
export const AGE_FLOOR_METADATA_KEY = 'ageFloorMet';

/** The one age limit a cook confirms before publishing. */
const PUBLISH_AGE_LIMIT = 16;

/**
 * Whether the signed claim says that the cook confirmed the publishing age limit. Pure.
 *
 * @param raw - The claim's value, as signed.
 * @returns True only for the limit itself.
 */
export function parsePublishAgeMet(raw: unknown): boolean {
    return raw === PUBLISH_AGE_LIMIT;
}
