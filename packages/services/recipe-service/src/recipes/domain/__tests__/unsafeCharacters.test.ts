/** No honest text of the golden set of format 1 is refused. */
import { GOLDEN_RUNS, GOLDEN_SET, GOLDEN_TITLES } from '@kitchensink/wording-fingerprint/golden-set';
import { describe, expect, it } from 'vitest';

import { unsafeWordOf } from '../unsafeCharacters.js';

/** The one golden text that is disguised on purpose: it holds a Cyrillic capital that looks like B. */
const DISGUISED = '\u0412ake';

const texts = [
    ...GOLDEN_SET.map(([text]) => text),
    ...GOLDEN_RUNS.flatMap(([steps]) => steps),
    ...GOLDEN_TITLES.map(([title]) => title),
];

describe('unsafeWordOf over the golden set', () => {
    it('refuses only the disguised word', () => {
        const refused = texts.flatMap((text) => unsafeWordOf(text)?.word ?? []);

        expect(texts.length).toBeGreaterThan(GOLDEN_SET.length);
        expect(refused).toEqual([DISGUISED]);
    });
});
