/**
 * Mutation lens: count an inserted break point as a cook's character, at the span's start, inside it or at its end, and
 * a row fails.
 */
import { describe, expect, it } from 'vitest';

import { drawnSpan } from '../drawnSpan.js';

describe('drawnSpan', () => {
    const text = 'Stir for 5 min.';
    const span = { start: 9, end: 14 };

    it('is the same span where nothing was inserted', () => {
        expect(drawnSpan(text, text, span)).toEqual(span);
    });

    it('moves past the break points before and inside the time, and leaves out one after it', () => {
        const drawn = 'S\u00adtir for 5 m\u00adin\u200b.';
        const moved = drawnSpan(text, drawn, span);

        expect(drawn.slice(moved.start, moved.end)).toBe('5 m\u00adin');
    });

    it('keeps a break point the cook typed as one of her characters', () => {
        expect(drawnSpan('a\u200bb 5', 'a\u200bb 5', { start: 4, end: 5 })).toEqual({ start: 4, end: 5 });
    });
});
