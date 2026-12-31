/**
 * @module publicPagePath — which web addresses anybody may read, so that nothing there sends a reader to sign-in.
 */
import { BASE_PATH } from '@/lib/basePath';
import { localeFromPathname } from '@/lib/i18n';
import { withoutBasePath } from '@/lib/signInReturn';

/** The pages anybody may read, without the locale. */
const PUBLIC_PAGES: readonly string[] = ['/legal/sources'];

/**
 * Whether anybody may read the page at this address. Pure.
 *
 * @param pathname - The address's path, with or without the preview basePath.
 * @param basePath - The preview basePath to strip; defaults to the build's.
 * @returns `true` for a public page under a routed locale.
 */
export function isPublicPagePath(pathname: string, basePath: string = BASE_PATH): boolean {
    const path = withoutBasePath(pathname, basePath) ?? '';
    const locale = localeFromPathname(path);

    return locale !== null && PUBLIC_PAGES.includes(path.slice(locale.length + 1));
}
