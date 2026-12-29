/*
 * ⚠️ GENERATED FILE — DO NOT EDIT.
 *
 * Copied verbatim from the identity service, which AUTHORS the wire contract. Edit the
 * source and regenerate: `npm run contract:generate --workspace=@kitchensink/identity-service`.
 *
 * CI fails on any difference between this directory and a fresh regeneration, so a hand-edit here is
 * discarded rather than shipped.
 */
// Source: packages/services/identity/src/ageAssurance/ageAssurance.schema.ts

/**
 * THE `/api/v1/users/me/age-assurance` WIRE CONTRACT — authored here, in the service, and copied verbatim into
 * `@kitchensink/schema-identity` (`docs/CODING_STANDARDS.md` §15.2, ADR-0014). Decided in ADR-0116.
 *
 * A cook confirms once that they are 16 or over. No birth date and no age crosses the wire.
 *
 * IMPORT RESTRICTION (enforced by `@kitchensink/contract-gen`): this file may import ONLY `zod` and flat sibling
 * `*.schema.js` modules.
 */
import { z } from 'zod';

/**
 * Request body for `POST /api/v1/users/me/age-assurance`.
 *
 * STRICT, so a field this server does not know is a `400` and not silently dropped: a body that names another account
 * is refused whole.
 */
export const recordAgeAssuranceRequestSchema = z.strictObject({
    floor: z.literal(16),
    /** The wording the cook saw. */
    wordingVersion: z.literal('ageConfirm.v1'),
    /** The language the question was shown in, as a language tag. The database holds the same two rules. */
    locale: z
        .string()
        .min(2)
        .max(35)
        .regex(/^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/),
});

/** Request body for `POST /api/v1/users/me/age-assurance`. */
export type RecordAgeAssuranceRequest = z.infer<typeof recordAgeAssuranceRequestSchema>;

/**
 * Response of `GET /api/v1/users/me/age-assurance`: the floor ON RECORD, or `null` with none. The reader decides what a
 * floor allows.
 *
 * A whole number and not the literal 16, so another floor can be added without a break.
 */
export const ageAssuranceSchema = z.object({ floorMet: z.int().nullable() });

/** Response of `GET /api/v1/users/me/age-assurance`. */
export type AgeAssurance = z.infer<typeof ageAssuranceSchema>;
