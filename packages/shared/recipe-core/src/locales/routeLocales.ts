export const CATALOG_LANGUAGES: readonly string[] = [];
export const DEFAULT_ROUTE_LOCALE = '';
export function isRouteLocale(_tag: string, _options?: { pseudo: boolean }): boolean {
    return false;
}
export function negotiateRouteLocale(_tags: readonly string[]): string {
    return '';
}
export function formatTagFor(_route: string, _engine?: (tag: string) => string): string {
    return '';
}
