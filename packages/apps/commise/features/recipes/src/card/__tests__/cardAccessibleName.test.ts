/**
 * The card's accessible name (A11Y1 #555, AE3 and AE4): "<title>, <status word>", the title alone for a public recipe.
 * The status word is the one the badge draws, so these cases feed the function the same `{ status, text }` pair.
 */
import { describe, expect, it } from 'vitest';

import { cardAccessibleName, cardNameSuffix } from '../cardAccessibleName.js';

describe('cardAccessibleName', () => {
    it.each([
        ['draft', 'Draft'],
        ['hidden', 'Hidden'],
        ['private', 'Private'],
    ] as const)('names a %s card "<title>, <word>"', (status, text) => {
        expect(cardAccessibleName('Weeknight pad thai', { status, text })).toBe(`Weeknight pad thai, ${text}`);
    });

    it('gives a public card its title alone', () => {
        expect(cardAccessibleName('Weeknight pad thai', { status: 'public', text: 'Public' })).toBe(
            'Weeknight pad thai',
        );
    });

    it('gives the title alone when the status word is empty', () => {
        expect(cardAccessibleName('Pad thai', { status: 'hidden', text: '' })).toBe('Pad thai');
    });

    it('does not double the comma of a title that ends in one', () => {
        expect(cardAccessibleName('Salt,', { status: 'draft', text: 'Draft' })).toBe('Salt, Draft');
    });

    it('exposes the suffix alone, so the web link can append it to the visible title', () => {
        expect(cardNameSuffix('Pad thai', { status: 'hidden', text: 'Hidden' })).toBe(', Hidden');
        expect(cardNameSuffix('Pad thai', { status: 'public', text: 'Public' })).toBe('');
    });
});
