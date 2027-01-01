/** The public-version switch (FR-090): which setting values open it. */
import { describe, expect, it } from 'vitest';

import { publicVersionMarketsOf, publicVersionsOpen } from '../publicVersionSwitch.js';

describe('publicVersionMarketsOf and publicVersionsOpen', () => {
    it.each([
        ['empty', '', []],
        ['spaces alone', '   ', []],
        ['commas alone', ' , ,', []],
        ['a market we do not know', 'ZZ', []],
        ['one market', 'US', ['US']],
        ['a market in lower case', 'us', ['US']],
        ['a known and an unknown market', 'US,ZZ', ['US']],
        ['a market named twice', 'US,US', ['US']],
        ['spaces around the codes', ' us , gb ', ['GB', 'US']],
        ['a word that is no code', 'all', []],
        ['a market outside the English formats', 'BR', ['BR']],
    ])('reads %s', (_name, setting, markets) => {
        const read = publicVersionMarketsOf(setting);

        expect([...read].sort((a, b) => a.localeCompare(b))).toStrictEqual(markets);
        expect(publicVersionsOpen(read)).toBe(markets.length > 0);
    });
});
