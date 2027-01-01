/**
 * The address of a public recipe, `/{locale}/recipe/{id}/{slug}`, for web and native. `id` is the recipe's public id.
 *
 * @pattern Value Object — one builder and one parser for the path
 */
import { isRouteLocale, type RouteLocale } from '@kitchensink/recipe-core/locales/route-locales';
import { regexes } from 'zod/v4/core';

/** The origin that a shared link names. */
export const PUBLIC_WEB_ORIGIN = 'https://commise.app';

/** The segment after the locale. */
export const PUBLIC_RECIPE_SEGMENT = 'recipe';

/** The pattern that the contract's recipe id (`z.uuid()`) is checked against. */
export const RECIPE_ID_PATTERN = regexes.uuid();

/** The parts of a public recipe's address. */
export interface PublicRecipeAddress {
    readonly locale: RouteLocale;
    /** The public id. */
    readonly id: string;
    readonly slug?: string;
}

/**
 * @param address - The parts.
 * @returns The path, without an origin. Pure.
 */
export function buildPublicRecipePath({ locale, id, slug }: PublicRecipeAddress): string {
    const path = `/${locale}/${PUBLIC_RECIPE_SEGMENT}/${id}`;
    const name = usableSlug(slug);

    return name === undefined ? path : `${path}/${encodeURIComponent(wellFormed(name))}`;
}

/** A browser shortens a path that ends in one of these, so none of them is a slug. */
function usableSlug(slug: string | undefined): string | undefined {
    return slug === '' || slug === '.' || slug === '..' ? undefined : slug;
}

/** `String.prototype.toWellFormed`, which the compile target does not have: `encodeURIComponent` throws without it. */
function wellFormed(text: string): string {
    return Array.from(text, (char) =>
        char.length === 1 && char >= '\uD800' && char <= '\uDFFF' ? '\uFFFD' : char,
    ).join('');
}

function decoded(segment: string): string {
    try {
        return decodeURIComponent(segment);
    } catch {
        return segment;
    }
}

/**
 * @param pathname - A path, without an origin, a query or a base path.
 * @returns Its parts, or `undefined` when it is no public recipe address. Pure.
 */
export function parsePublicRecipePath(pathname: string): PublicRecipeAddress | undefined {
    const [root, locale = '', section, id = '', slug = '', ...rest] = pathname.split('/');

    if (
        root !== '' ||
        !isRouteLocale(locale) ||
        section !== PUBLIC_RECIPE_SEGMENT ||
        !RECIPE_ID_PATTERN.test(id) ||
        rest.length > 0
    ) {
        return undefined;
    }

    const name = usableSlug(decoded(slug));

    return name === undefined ? { locale, id } : { locale, id, slug: name };
}
