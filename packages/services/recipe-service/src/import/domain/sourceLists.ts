/**
 * How a website is named on the source lists, and when a listed name covers it.
 *
 * @param url - A proved web address, with its scheme.
 * @returns The one stored form of its host: lower case, ASCII, no `www.`, no port, no trailing dot. Pure.
 */
export function siteOf(url: string): string {
    let host = new URL(url).hostname;

    // A loop, because a pattern for "every dot at the end" backtracks.
    while (host.endsWith('.')) {
        host = host.slice(0, -1);
    }

    return host.replace(/^www\./, '');
}

/**
 * Whether `site` is on a website list: a listed site covers its subdomains, and never a longer name that only ends in
 * the same letters.
 *
 * @param sites - The listed websites, in {@link siteOf}'s form.
 * @param site - A website in {@link siteOf}'s form.
 * @returns Whether it is covered. Pure.
 */
export function listCovers(sites: ReadonlySet<string>, site: string): boolean {
    return [...sites].some((listed) => site === listed || site.endsWith(`.${listed}`));
}
