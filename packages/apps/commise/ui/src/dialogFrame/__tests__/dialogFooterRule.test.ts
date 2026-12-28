/**
 * The two pure rules of the dialog card's footer (`docs/design/compactHeightLayout.md` §3.1 and §9.2): when the footer
 * leaves the pinned slot for the scroller, and which body height belongs to the pass before that move. Rows F2, F2b and
 * F8b of the footer fix. Each row feeds both sides of a limit, so a `>` that became `>=`, a dropped condition or a
 * counted title is a red row.
 */
import { describe, expect, it } from 'vitest';

import { dialogFooterScrolls, isBodyHeightBeforeMove } from '../dialogFooterRule.js';

describe('dialogFooterScrolls', () => {
    it('F2: a footer of exactly half the card stays pinned and one dp more moves, when the content does not fit', () => {
        expect(dialogFooterScrolls({ card: 200, content: 300, footer: 100 })).toBe(false);
        expect(dialogFooterScrolls({ card: 200, content: 300, footer: 101 })).toBe(true);
    });

    it('F2b: a card that shows everything keeps its footer, and one dp too many moves it', () => {
        expect(dialogFooterScrolls({ card: 252, content: 100, footer: 150 })).toBe(false);
        expect(dialogFooterScrolls({ card: 252, content: 102, footer: 150 })).toBe(false);
        expect(dialogFooterScrolls({ card: 252, content: 103, footer: 150 })).toBe(true);
    });

    it('stays pinned while the card or the footer is unmeasured', () => {
        expect(dialogFooterScrolls({ card: 0, content: 300, footer: 152 })).toBe(false);
        expect(dialogFooterScrolls({ card: 126, content: 300, footer: 0 })).toBe(false);
    });

    it('moves a footer taller than the card, whatever the content', () => {
        expect(dialogFooterScrolls({ card: 126, content: 10, footer: 152 })).toBe(true);
    });
});

describe('isBodyHeightBeforeMove', () => {
    const pinned = { footerScrolls: false, content: 300, footer: 152 };

    it('F8b: skips a pinned body that the move will change: more than 3 dp below the footer and the content', () => {
        expect(isBodyHeightBeforeMove({ ...pinned, body: 48 })).toBe(true);
    });

    it('F8b: reports a body within 3 dp of the footer, and one above it', () => {
        expect(isBodyHeightBeforeMove({ ...pinned, body: 149 })).toBe(false);
        expect(isBodyHeightBeforeMove({ ...pinned, body: 148 })).toBe(true);
        expect(isBodyHeightBeforeMove({ ...pinned, body: 200 })).toBe(false);
    });

    it('F8b: reports a body within the card borders of the content, and skips one more dp below', () => {
        const content40 = { footerScrolls: false, content: 40, footer: 152 };

        expect(isBodyHeightBeforeMove({ ...content40, body: 40 })).toBe(false);
        expect(isBodyHeightBeforeMove({ ...content40, body: 39 })).toBe(false);
        expect(isBodyHeightBeforeMove({ ...content40, body: 37 })).toBe(false);
        expect(isBodyHeightBeforeMove({ ...content40, body: 36 })).toBe(true);
    });

    it('F8b: reports every height once the footer has moved', () => {
        expect(isBodyHeightBeforeMove({ ...pinned, footerScrolls: true, body: 48 })).toBe(false);
    });
});
