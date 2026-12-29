/**
 * `sourceLinkKey` (T077): the key of a proved web link. Every expected key is a whole address written by hand. A row whose
 * key is its own address is a form that must STAY, because two pages under one key is the mistake that cannot be undone.
 */
import { describe, expect, it } from 'vitest';

import { parseSourceLink } from '../sourceLink.js';
import { sourceLinkKey } from '../sourceLinkKey.js';

const BASE = 'https://www.example.com/recipes/pie';
const HOME = 'https://example.com/';

/** Written out here, never read from the module, so a name taken off the list turns its row red. */
const TRACKING_NAMES = [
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
];

const SAME_AS_BASE: readonly (readonly [string, string])[] = [
    [BASE, BASE],
    [`${BASE}#comments`, BASE],
    [`${BASE}/`, BASE],
    [`${BASE}//`, BASE],
    [`${BASE}?`, BASE],
    [`${BASE}?utm_source=mail&utm_medium=x`, BASE],
    [`${BASE}?fbclid=abc`, BASE],
    [`${BASE}?fbclid`, BASE],
    [`${BASE}/?utm_source=mail#top`, BASE],
    ['HTTPS://WWW.Example.com:443/recipes/pie', BASE],
    ...TRACKING_NAMES.map((name) => [`${BASE}?${name}=1`, BASE] as const),
];

/** Addresses that keep a key of their own. */
const STAYS = [
    `${BASE}?id=2`,
    `${BASE}?ref=home`,
    'http://www.example.com/recipes/pie',
    'https://example.com/recipes/pie',
    'https://www.example.com/recipes/Pie',
    `${BASE}/print`,
    'https://m.example.com/recipes/pie',
    `${BASE}/amp`,
    'https://www.example.com:8443/recipes/pie',
    'https://www.example.com/recipes//pie',
    `${BASE}?next=/a/`,
    `${BASE}?next=/a`,
    'https://www.example.com/recipes/a%2Fb',
    'https://www.example.com/recipes/a/b',
    `${BASE}?a=1&b=2`,
    `${BASE}?b=2&a=1`,
    `${BASE}?id=2&id=3`,
    `${BASE}?id=3`,
    `${BASE}?utmost=1`,
    `${BASE}?my_utm_source=1`,
    `${BASE}?fbclid2=1`,
    `${BASE}?UTM_Source=x`,
    `${BASE}?utm%5Fsource=x`,
    `${BASE}?q=utm_source`,
    `${BASE}?q=fbclid`,
    `${BASE}?gad_other=1`,
    `${BASE}?source=a`,
    `${BASE}?id=a`,
    `${BASE}?p=a`,
    `${BASE}?si=a`,
    `${BASE}?__s=a`,
    `${BASE}?_gl=a`,
    `${BASE}?gbraid=a`,
    `${BASE}?igsh=a`,
    `${BASE}?igshid=a`,
    `${BASE}??id=2`,
    `${BASE}???a`,
    `${BASE}??utm_source=1`,
];

const CUT: readonly (readonly [string, string])[] = [
    [`${BASE}?id=2&utm_source=mail`, `${BASE}?id=2`],
    [`${BASE}?id=a/b&fbclid=1`, `${BASE}?id=a/b`],
    [`${BASE}?print&fbclid=1`, `${BASE}?print`],
    [HOME, HOME],
    ['https://example.com', HOME],
    ['https://example.com/?utm_source=mail', HOME],
    // A last full stop or bracket is part of the address once proved: only a second reading of a text would take it off.
    ['https://www.example.com/recipes/pie./', 'https://www.example.com/recipes/pie.'],
    ['https://www.example.com/recipes/pie!?utm_source=x', 'https://www.example.com/recipes/pie!'],
    ['https://www.example.com/recipes/what)/', 'https://www.example.com/recipes/what)'],
    [`${BASE}?q=a.&fbclid=1`, `${BASE}?q=a.`],
];

describe('sourceLinkKey', () => {
    it.each([...SAME_AS_BASE, ...STAYS.map((address) => [address, address] as const), ...CUT])(
        'keys %s as %s',
        (address, key) => {
            expect(sourceLinkKey(address)).toBe(key);
            expect(sourceLinkKey(key)).toBe(key);
            expect(key.length).toBeLessThanOrEqual(new URL(address).href.length);
        },
    );

    it.each(['apple pie', 'http://localhost/pie', 'https://commise.app/recipes/1'])(
        'has no key for %s: the parser refuses it first',
        (text) => {
            expect(parseSourceLink(text).ok).toBe(false);
        },
    );
});
