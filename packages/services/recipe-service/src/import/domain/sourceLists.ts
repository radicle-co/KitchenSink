export function siteOf(url: string): string {
    return url;
}

export function listCovers(sites: ReadonlySet<string>, site: string): boolean {
    return sites.has(site);
}
