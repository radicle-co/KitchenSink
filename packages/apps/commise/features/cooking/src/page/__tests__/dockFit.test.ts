/**
 * Mutation lens: keep the glyphs where the pair no longer fits, count a glyph a button does not have, or measure a
 * one-row dock by the whole page, and a row fails.
 */
import { describe, expect, it } from 'vitest';

import { dockShowsGlyphs } from '../dockFit.js';

const PAIR = [
    { label: 'Back', icon: 'chevronLeft' },
    { label: 'Next step', icon: 'chevronRight' },
] as const;

const at = (width: number, height: number, scale = 1) => dockShowsGlyphs({ width, height, scale }, PAIR);

describe('dockShowsGlyphs', () => {
    it('keeps them on a phone at the default text size', () => {
        expect(at(390, 844)).toBe(true);
        expect(at(320, 568)).toBe(true);
    });

    it('drops them at 320 and 200% text, where the words alone still fit', () => {
        expect(at(320, 568, 2)).toBe(false);
    });

    it('measures a one-row dock by the room of its buttons, not by the page', () => {
        expect(at(2000, 900, 1.9)).toBe(false);
    });

    it('counts no glyph for buttons that have none', () => {
        expect(dockShowsGlyphs({ width: 320, height: 568, scale: 1 }, [{ label: 'a' }, { label: 'b' }])).toBe(true);
    });
});
