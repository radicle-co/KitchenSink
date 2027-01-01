/**
 * `make*` factories for the public-version answers. Each answer is parsed with its published schema as it is built, so
 * a test cannot serve a body the service could not send.
 */
import {
    importViewSchema,
    publicVersionJobResponseSchema,
    publicVersionOfferResponseSchema,
} from '@kitchensink/schema-recipe';
import type { ImportView, PublicVersionJobResponse, PublicVersionOfferResponse } from '@kitchensink/schema-recipe';

export const FIXTURE_JOB_UUID = '00000000-0000-4000-8000-00000000e001';
export const FIXTURE_IMPORT_UUID = '00000000-0000-4000-8000-00000000e002';
export const FIXTURE_PUBLIC_RECIPE_UUID = '00000000-0000-4000-8000-00000000e003';
export const FIXTURE_PRIVATE_RECIPE_UUID = '00000000-0000-4000-8000-00000000e004';

/** A job that is still being written, which holds no text. */
export function makeWritingJob(): PublicVersionJobResponse {
    return publicVersionJobResponseSchema.parse({ state: 'writing', attempts: 1 });
}

/** A finished version waiting for the cook. */
export function makeReadyJob(): PublicVersionJobResponse {
    return publicVersionJobResponseSchema.parse({
        state: 'ready',
        attempts: 1,
        output: {
            title: 'Soup',
            steps: [{ text: 'Boil it.' }],
            ingredients: [],
            servings: 2,
            prepTimeMinutes: null,
            cookTimeMinutes: 10,
            totalTimeMinutes: 10,
        },
        leftOut: [],
        shownVersion: 'v1',
    });
}

/** The later route's offer of a free choice. */
export function makeChoiceOffer(): PublicVersionOfferResponse {
    return publicVersionOfferResponseSchema.parse({ offer: { kind: 'choice', credit: 'free' } });
}

/** One page of an import that holds one pasted item at `ordinal`, not yet saved. */
export function makeImportView(ordinal = 0): ImportView {
    return importViewSchema.parse({
        id: FIXTURE_IMPORT_UUID,
        matchMode: 'keepAsWritten',
        visibility: 'private',
        cursorOrdinal: ordinal,
        reviewClosed: false,
        version: 'v1',
        expectedTotal: 1,
        allowance: { limit: 15, used: 1, resetsAt: null },
        pause: null,
        counts: { total: 1, received: 0, parsing: 0, matched: 1, saved: 0, refused: 0 },
        items: [
            {
                ordinal,
                title: 'Soup',
                stage: 'matched',
                review: 'pending',
                statement: null,
                visibility: null,
                recipeId: null,
                issue: null,
                channel: 'paste',
            },
        ],
        nextAfter: null,
    });
}
