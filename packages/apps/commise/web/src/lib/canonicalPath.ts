import { formatTagFor } from '@kitchensink/recipe-core/locales/route-locales';

/**
 * The canonical address of a page: its own path, under the address of the format tag its dates and numbers use
 * (ADR-0107 decision 5), so `/en-BR/...` names `/en-001/...` and `/en-GB/...` names itself. The query is not part of
 * the pathname, so none is kept. Pure.
 *
 * @param route - The route locale of the address, a route locale the layout has already accepted.
 * @param pathname - The request path as `usePathname()` gives it (locale first, no basePath).
 * @returns The path, without the basePath.
 */
export function canonicalPathFor(route: string, pathname: string): string {
    const [, , ...rest] = pathname.split('/');
    const below = rest.length === 0 ? '' : `/${rest.join('/')}`;

    return `/${formatTagFor(route as `en-${string}`)}${below}`;
}
