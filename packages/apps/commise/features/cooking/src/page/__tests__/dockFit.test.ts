/**
 * Mutation lens: keep the glyphs where the pair no longer fits, count a glyph a button does not have, or measure a
 * one-row dock by the whole page, and a row fails.
 */
import { describe, expect, it } from 'vitest';

import { dockPrimaryLabel, dockShowsGlyphs } from '../dockFit.js';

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
        // Sideways the pair has 340; a wide desktop has what the recipe column leaves.
        expect(at(844, 390, 1.9)).toBe(false);
        expect(at(2000, 900, 1.9)).toBe(true);
    });

    it('gives a narrow desktop only what its second column has', () => {
        // At 1024 the recipe column, the gap and the sides leave 256.
        const longer = [
            { label: 'Zurück', icon: 'chevronLeft' },
            { label: 'Nächster Schritt', icon: 'chevronRight' },
        ] as const;

        expect(dockShowsGlyphs({ width: 1024, height: 800, scale: 1 }, longer)).toBe(false);
        expect(dockShowsGlyphs({ width: 1280, height: 800, scale: 1 }, longer)).toBe(true);
    });

    it('counts no glyph for buttons that have none', () => {
        // The words alone fit at 320 and 200% text; with two glyphs they do not.
        expect(
            dockShowsGlyphs({ width: 320, height: 568, scale: 2 }, [{ label: 'Back' }, { label: 'Next step' }]),
        ).toBe(true);
    });
});

describe('dockPrimaryLabel', () => {
    const END = { label: 'Back to the recipe', shortLabel: 'Back to recipe' };
    const labelAt = (width: number, scale: number) =>
        dockPrimaryLabel({ width, height: 700, scale }, [{ label: 'Back' }, END]);

    it('keeps the full words while they fit a row of their own', () => {
        expect(labelAt(320, 1)).toBe('Back to the recipe');
        expect(labelAt(390, 2)).toBe('Back to the recipe');
    });

    it('takes the short words at 320 and 200% text', () => {
        expect(labelAt(320, 2)).toBe('Back to recipe');
    });

    it('keeps the full words of a button with no short form', () => {
        expect(
            dockPrimaryLabel({ width: 200, height: 700, scale: 2 }, [{ label: 'Back' }, { label: 'Next step' }]),
        ).toBe('Next step');
    });
});

/** Both pairs at every phone width and text size, worked out by hand from the button's pads, glyph and gaps. */
describe('the dock at every phone size', () => {
    const END_PAIR = [
        { label: 'Back', icon: 'chevronLeft' },
        { label: 'Back to the recipe', shortLabel: 'Back to recipe' },
    ] as const;

    it.each([
        [320, 1, true, 'Back to the recipe'],
        [320, 1.25, true, 'Back to the recipe'],
        [320, 1.5, false, 'Back to recipe'],
        [320, 2, false, 'Back to recipe'],
        [360, 1, true, 'Back to the recipe'],
        [360, 1.25, true, 'Back to the recipe'],
        [360, 1.5, true, 'Back to the recipe'],
        [360, 2, false, 'Back to the recipe'],
        [375, 1, true, 'Back to the recipe'],
        [375, 1.25, true, 'Back to the recipe'],
        [375, 1.5, true, 'Back to the recipe'],
        [375, 2, false, 'Back to the recipe'],
        [390, 1, true, 'Back to the recipe'],
        [390, 1.25, true, 'Back to the recipe'],
        [390, 1.5, true, 'Back to the recipe'],
        [390, 2, false, 'Back to the recipe'],
    ] as const)('at %i wide and %ix text, glyphs %s and "%s"', (width, scale, glyphs, words) => {
        expect(at(width, 844, scale)).toBe(glyphs);
        expect(dockPrimaryLabel({ width, height: 844, scale }, END_PAIR)).toBe(words);
    });
});

describe('the order in which the dock gives way', () => {
    const GERMAN = [
        { label: 'Zurück', icon: 'chevronLeft' },
        { label: 'Beenden', shortLabel: 'Fertig' },
    ] as const;

    it('shortens the words for one row before it takes a second row', () => {
        expect(dockPrimaryLabel({ width: 320, height: 568, scale: 2 }, GERMAN)).toBe('Fertig');
    });

    it('takes the full words again where the pair needs two rows', () => {
        expect(dockPrimaryLabel({ width: 320, height: 568, scale: 2.6 }, GERMAN)).toBe('Beenden');
    });
});
