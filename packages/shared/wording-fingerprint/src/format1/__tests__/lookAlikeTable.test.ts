// @vitest-environment node
/**
 * The committed look-alike table: a regeneration gives no diff, and the letters that lose their row are pinned.
 */
import { readFileSync } from 'node:fs';

import { parseConfusables } from '@kitchensink/difference-check/parse-confusables';
import { describe, expect, it } from 'vitest';

import { loadUnicodeData } from '../../../scripts/loadUnicodeData.js';
import { deriveLookAlikes } from '../deriveLookAlikes.js';
import { lookAlikeSourceOf, renderLookAlikes } from '../renderLookAlikes.js';

const fileOf = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

/** The letters that lose their row because another letter of their script keeps the same target. */
const DROPPED = 'ϻσϸϭьᲀҽһᲂᲃᲄᲅүшѡӏꙇզռןھہەၚꮐꮟᗞᗪᖯᗷᕽⳑⳏꓓꓲꮷꮢꮁꮮꮍꮤꮒꮥ𑜎𑜏𑣒𑣄𑣎𑣈𑣗𖼨';

describe('the look-alike table', () => {
    it('is what the generator renders from the file and the pinned package', async () => {
        const rendered = renderLookAlikes(await loadUnicodeData(), fileOf('unicode17/confusables.txt'));

        expect(fileOf('format1/lookAlikes.generated.ts')).toBe(rendered);
    }, 60_000);
});

describe('the look-alike derivation over Unicode 17.0.0', () => {
    it('drops exactly the pinned letters, one row for each target in a script other than Latin', async () => {
        const source = lookAlikeSourceOf(
            await loadUnicodeData(),
            parseConfusables(fileOf('unicode17/confusables.txt')),
        );
        const { dropped } = deriveLookAlikes(source);

        expect(dropped).toHaveLength(51);
        expect(dropped.join('')).toBe(DROPPED);
    }, 60_000);
});
