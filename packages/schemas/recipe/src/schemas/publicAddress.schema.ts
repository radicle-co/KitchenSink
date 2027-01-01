/*
 * ⚠️ GENERATED FILE — DO NOT EDIT.
 *
 * Copied verbatim from the recipe service, which AUTHORS the wire contract. Edit the
 * source and regenerate: `npm run contract:generate --workspace=@kitchensink/recipe-service`.
 *
 * CI fails on any difference between this directory and a fresh regeneration, so a hand-edit here is
 * discarded rather than shipped.
 */
// Source: packages/services/recipe-service/src/publicRead/publicAddress.schema.ts

/**
 * The wire of the lookups of a public recipe's address. No route of it takes a credential.
 *
 * SOURCE OF TRUTH, copied into `@kitchensink/schema-recipe`, so it imports `zod` only.
 */
import { z } from 'zod';

/** `GET /api/v1/public/{locale}/recipes/{id}/retired`. */
export const publicRecipeRetiredResponseSchema = z.object({
    retired: z.boolean().describe('Whether this is a public id that ended. `false` for every other address.'),
});
export type PublicRecipeRetiredResponse = z.infer<typeof publicRecipeRetiredResponseSchema>;

/** `GET /api/v1/public/{locale}/recipes/{id}/address`, the `200`. */
export const publicRecipeAddressResponseSchema = z.object({
    publicId: z.uuid().describe("The recipe's current public id."),
});
export type PublicRecipeAddressResponse = z.infer<typeof publicRecipeAddressResponseSchema>;

/** The whole `404` body of a public read. It is not the error envelope: it has no message. */
export const publicRecipeNotAvailableSchema = z.object({ code: z.literal('NOT_AVAILABLE') });
export type PublicRecipeNotAvailable = z.infer<typeof publicRecipeNotAvailableSchema>;
