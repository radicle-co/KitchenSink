/**
 * The key of a proved web link: two addresses of one page get one key. In doubt, two addresses are two pages, because two
 * pages under one key cannot be split again.
 *
 * `http` and `https`, `www.` and the bare host, capitals in a path and the order of parameters are all kept. A site that
 * names its page after `#!` has one key for all its pages, as the `#` part is removed.
 *
 * ⚠️ A key is an address, never a text: do not read it again with `parseSourceLink`, which takes sentence punctuation off
 * the end and would then name another page.
 *
 * ⚠️ Stored keys: an evidence row keeps the key it was written with, and a clone copies its parent's, so an older key can
 * be worked out again from `source_url`.
 *
 * Not in the barrel: no wire shape reads it, and the contract fingerprint takes a followed file whole.
 *
 * @pattern Value Object
 */

/** Every parameter whose name starts with this is a campaign tag (Google Analytics campaign links). */
const TRACKING_PREFIX = 'utm_';

/**
 * Query parameters that only say where a visitor came from, compared as written.
 *
 * A new name needs a public source and no use but that. Sources: Firefox "Query Parameter Stripping"
 * (source.firefox.dev): `fbclid`, `mc_eid`, `_hsenc`, `mkt_tok`, `vero_id`, `oly_anon_id`, `oly_enc_id`. Brave's list for
 * every site (github.com/brave/adblock-lists, `brave-lists/query-filter.json`): `gclid`, `wbraid`, `dclid`, `srsltid`,
 * `msclkid`, `ttclid`, `twclid`, `yclid`. Google Ads help "About gad_* URL parameters": `gad_source`, `gad_campaignid`.
 * Mailchimp's e-commerce developer page: `mc_cid`.
 *
 * ⚠️ A longer list applied to a stored key gives the new key, so adding a name costs nothing until a row holds a page key
 * that another import is matched by. After that, a new name needs a migration of the stored keys in the same change, and a
 * decision about a page that already has two versions. Taking a name off can never be undone. In doubt, leave it off.
 */
const TRACKING_NAMES: ReadonlySet<string> = new Set([
    'fbclid',
    'mc_eid',
    'mc_cid',
    '_hsenc',
    'mkt_tok',
    'vero_id',
    'oly_anon_id',
    'oly_enc_id',
    'gclid',
    'wbraid',
    'dclid',
    'srsltid',
    'msclkid',
    'ttclid',
    'twclid',
    'yclid',
    'gad_source',
    'gad_campaignid',
]);

/** `path` without the slashes at its end, by a loop: a pattern over a long run of slashes is not linear. */
function withoutLastSlashes(path: string): string {
    let end = path.length;

    while (end > 0 && path.charAt(end - 1) === '/') {
        end -= 1;
    }

    return path.slice(0, end);
}

/** Whether one part of a query is a tracking parameter. A part without `=` is only a name. */
function isTrackingPart(part: string): boolean {
    const equals = part.indexOf('=');
    const name = equals === -1 ? part : part.slice(0, equals);

    return name.startsWith(TRACKING_PREFIX) || TRACKING_NAMES.has(name);
}

/**
 * The key of a web page: the address without its `#fragment`, the slashes at the end of its path and its tracking
 * parameters. Every other part stays character for character, so `URL.searchParams`, which rewrites, is not used.
 *
 * @param address - The proved web address (`parseSourceLink`'s `url`).
 * @returns The key: never longer than the address, and its own key. Pure.
 */
export function sourceLinkKey(address: string): string {
    const page = new URL(address);

    page.hash = '';
    // The URL object gives a home page its `/` back.
    page.pathname = withoutLastSlashes(page.pathname);

    const kept = page.search
        .slice(1)
        .split('&')
        .filter((part) => !isTrackingPart(part))
        .join('&');

    // The `search` setter takes one leading `?` off, so it is written here: `??id=2` must not become `?id=2`.
    page.search = kept === '' ? '' : `?${kept}`;

    return page.href;
}
