/**
 * The signed-out reads of a recipe. They send no credential, so they stand apart from `RecipeServiceClient`, and they
 * import no React.
 */
import {
    publicRecipeAddressResponseSchema,
    publicRecipeNotAvailableSchema,
    publicRecipeRetiredResponseSchema,
} from '@kitchensink/schema-recipe';

import { UnexpectedResponseError } from './errors.js';
import { withoutTrailingSlashes } from './withoutTrailingSlashes.js';

/** Where to ask, and how. */
export interface PublicReadOptions {
    /** The recipe service's origin. */
    readonly baseUrl: string;
    /** A test double; the platform's `fetch` otherwise. */
    readonly fetch?: typeof fetch;
    /** The caller's time limit. Without it a service that never answers holds the caller for ever. */
    readonly signal: AbortSignal;
}

async function ask(
    { baseUrl, fetch: send = fetch, signal }: PublicReadOptions,
    locale: string,
    id: string,
    lookup: 'retired' | 'address',
): Promise<Response> {
    const path = `/api/v1/public/${encodeURIComponent(locale)}/recipes/${encodeURIComponent(id)}/${lookup}`;

    return send(`${withoutTrailingSlashes(baseUrl)}${path}`, { signal });
}

/**
 * Whether a public id ended.
 *
 * @throws {RecipeServiceClientError} for any status but `200`; the parser's error for a `200` of another shape.
 * @sideEffect Performs an HTTP request without a credential.
 */
export async function isPublicRecipeRetired(options: PublicReadOptions, locale: string, id: string): Promise<boolean> {
    const response = await ask(options, locale, id, 'retired');

    if (response.status !== 200) {
        throw new UnexpectedResponseError(response.status);
    }

    return publicRecipeRetiredResponseSchema.parse(await response.json()).retired;
}

/**
 * The public id of the open recipe that a row id or a current public id names.
 *
 * @returns The public id, or `undefined` for the not-available answer.
 * @throws {RecipeServiceClientError} for any other status; the parser's error for a `200` of another shape.
 * @sideEffect Performs an HTTP request without a credential.
 */
export async function getPublicRecipeAddress(
    options: PublicReadOptions,
    locale: string,
    id: string,
): Promise<string | undefined> {
    const response = await ask(options, locale, id, 'address');

    if (response.status === 200) {
        return publicRecipeAddressResponseSchema.parse(await response.json()).publicId;
    }

    if (
        response.status === 404 &&
        publicRecipeNotAvailableSchema.safeParse(await response.json().catch(() => undefined)).success
    ) {
        return undefined;
    }

    throw new UnexpectedResponseError(response.status);
}
