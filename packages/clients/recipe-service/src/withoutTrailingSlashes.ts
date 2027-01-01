/**
 * The base URL with any trailing slashes removed. Deliberately NOT `/\/+$/`: that regex backtracks
 * quadratically over a long run of slashes (measured at 1.6s for 100k), which is `js/polynomial-redos`. A base
 * URL comes from configuration rather than a request, so this is defence in depth, not a live exposure. Pure.
 */
export function withoutTrailingSlashes(url: string): string {
    let end = url.length;

    while (end > 0 && url.charAt(end - 1) === '/') {
        end -= 1;
    }

    return url.slice(0, end);
}
