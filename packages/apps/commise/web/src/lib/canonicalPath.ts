import { formatTagFromMap, type RouteLocale } from '@kitchensink/recipe-core/locales/route-locales';

/**
 * The canonical address of a page: its own path, under the address of the format tag its dates and numbers use
 * (ADR-0107 decision 5), so `/en-BR/...` names `/en-001/...` and `/en-GB/...` names itself. The query is not part of
 * the pathname, so none is kept. The tag comes from the generated map alone, never from the running engine, so the
 * server and the browser name the same address (R2-KTD12). Pure.
 *
 * @param route - The route locale of the address.
 * @param pathname - The request path as `usePathname()` gives it (locale first, no basePath).
 * @returns The path, without the basePath.
 */
export function canonicalPathFor(route: RouteLocale, pathname: string): string {
    const [, , ...rest] = pathname.split('/');
    const below = rest.length === 0 ? '' : `/${rest.join('/')}`;

    return `/${formatTagFromMap(route)}${below}`;
}
