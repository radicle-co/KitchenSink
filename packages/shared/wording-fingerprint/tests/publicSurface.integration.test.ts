// @vitest-environment node
/**
 * The three subpaths through the package name, so a wrong entry in the `exports` map fails here while the
 * relative-import unit tests stay green.
 */
import { comparisonForm, comparisonWords } from '@kitchensink/wording-fingerprint/comparison-words';
import { goldenMismatches } from '@kitchensink/wording-fingerprint/golden-set';
import { mixedScriptWords } from '@kitchensink/wording-fingerprint/script-mix';
import { describe, expect, it } from 'vitest';

describe('the public surface of @kitchensink/wording-fingerprint', () => {
    it('gives the comparison words and form of a text with a look-alike letter', () => {
        expect(comparisonWords('\u0412ake the pan')).toEqual(['bake', 'the', 'pan']);
        expect(comparisonForm('\u0412ake the pan')).toBe('bake the pan');
    });

    it('flags a word that mixes scripts', () => {
        expect(mixedScriptWords('Th\u0435 pan')).toEqual(['Th\u0435']);
    });

    it('finds no golden mismatch', () => {
        expect(goldenMismatches()).toEqual([]);
    });
});
