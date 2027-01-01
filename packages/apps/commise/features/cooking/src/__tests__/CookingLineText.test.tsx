/**
 * The words of a cooking line are measured in the face and at the size they are drawn in, `readingBody`.
 *
 * Mutation lens: pass `stepText` to `lineEms` or to `lineSegments`, and the word is set apart.
 */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CookingLineText } from '../CookingLineText.js';

describe('CookingLineText', () => {
    // "temperatures" is 6.33 em in Inter Regular and 6.58 em in Manrope SemiBold; the narrowest row holds 6.56 em of
    // the 18 px role, and 4.21 em of the 28 px one.
    it('keeps plain a word that fits the narrowest row only in the face it is drawn in', () => {
        const { container } = render(<CookingLineText text="temperatures" />);

        expect(container.textContent).toBe('temperatures');
        expect(container.querySelector('span')).toBeNull();
    });

    it('sets apart a word wider than the narrowest row', () => {
        const { container } = render(<CookingLineText text="Worcestershire" />);

        expect(container.querySelector('span.inline-block')).not.toBeNull();
    });
});
