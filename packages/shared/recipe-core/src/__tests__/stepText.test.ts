import { describe, expect, it } from 'vitest';

import { hasStepText } from '../stepText.js';

/** The one predicate for "a step with text" (008-FR-033a): whitespace is what `String.prototype.trim` removes. */
describe('hasStepText', () => {
    it.each([
        ['Heat the oil.', true],
        ['  Heat the oil.  ', true],
        ['x', true],
        ['', false],
        ['   ', false],
        ['\n\t', false],
        [' ', false],
        ['\ufeff', false],
        ['\u00a0', false],
        ['\u0085', true],
        ['\u200b', true],
    ])('%j -> %s', (text, expected) => {
        expect(hasStepText(text)).toBe(expected);
    });
});
