/**
 * The header's fit order (spec section 8, R43, AE24, AE35 without chevrons): the long place, then the short one, then
 * the Ingredients button as its sign alone. The expected words are typed from the requirement's table.
 *
 * Mutation lens: forget the text scale, the side edges, the gaps or a button's floor, or take the steps out of order,
 * and a row fails.
 */
import { describe, expect, it } from 'vitest';

import { headingFit } from '../headingFit.js';

const ENGLISH = { place: ['Step 4 of 6', '4 of 6'], ingredients: 'Ingredients' } as const;
const GERMAN = { place: ['Schritt 4 von 6', '4 von 6'], ingredients: 'Zutaten' } as const;

const fit = (width: number, scale: number, words: Parameters<typeof headingFit>[0]['words'] = ENGLISH) =>
    headingFit({ room: { width, height: 700, scale }, words });

describe('headingFit', () => {
    it.each([
        [390, 1],
        [375, 1],
        [360, 1],
    ])('keeps the long place and the word at %i wide, %ix text', (width, scale) => {
        expect(fit(width, scale)).toEqual({ place: 'Step 4 of 6', ingredientsWord: true });
    });

    it('shortens the place at 320, keeping the word', () => {
        expect(fit(320, 1)).toEqual({ place: '4 of 6', ingredientsWord: true });
    });

    it.each([390, 320])('drops to the sign at %i wide and 200%% text', (width) => {
        expect(fit(width, 2)).toEqual({ place: '4 of 6', ingredientsWord: false });
    });

    it('gives German its short place at 320 and its sign at 200%', () => {
        expect(fit(320, 1, GERMAN)).toEqual({ place: '4 von 6', ingredientsWord: true });
        expect(fit(320, 2, GERMAN)).toEqual({ place: '4 von 6', ingredientsWord: false });
        expect(fit(390, 1, GERMAN)).toEqual({ place: 'Schritt 4 von 6', ingredientsWord: true });
    });

    it('asks only about the place where there is no Ingredients button', () => {
        expect(fit(1280, 1, { place: ENGLISH.place })).toEqual({ place: 'Step 4 of 6', ingredientsWord: false });
    });
});

/** The labels at every phone width and text size, worked out by hand from the button's pads (12), heights and gaps. */
describe('headingFit at every phone size', () => {
    it.each([
        [320, 1, '4 of 6', true],
        [320, 1.25, '4 of 6', false],
        [320, 1.5, '4 of 6', false],
        [320, 2, '4 of 6', false],
        [360, 1, 'Step 4 of 6', true],
        [360, 1.25, '4 of 6', true],
        [360, 1.5, '4 of 6', false],
        [360, 2, '4 of 6', false],
        [375, 1, 'Step 4 of 6', true],
        [375, 1.25, '4 of 6', true],
        [375, 1.5, '4 of 6', false],
        [375, 2, '4 of 6', false],
        [390, 1, 'Step 4 of 6', true],
        [390, 1.25, '4 of 6', true],
        [390, 1.5, '4 of 6', true],
        [390, 2, '4 of 6', false],
    ] as const)('at %i wide and %ix text shows "%s"', (width, scale, place, ingredientsWord) => {
        expect(fit(width, scale)).toEqual({ place, ingredientsWord });
    });
});

describe('headingFit from ten steps on', () => {
    it.each([
        ['English', ['Step 10 of 12', '10 of 12', '10/12'], 'Ingredients', '10 of 12'],
        ['German', ['Schritt 10 von 12', '10 von 12', '10/12'], 'Zutaten', '10/12'],
    ] as const)(
        'takes the slash form in %s at 320 and 200%% text, after the sign alone',
        (_name, place, ingredients, at360) => {
            expect(fit(320, 2, { place, ingredients })).toEqual({ place: '10/12', ingredientsWord: false });
            expect(fit(390, 1, { place, ingredients }).ingredientsWord).toBe(true);
            expect(fit(390, 1, { place, ingredients }).place).not.toBe('10/12');
            // Where the short words fit beside the sign, they stay.
            expect(fit(360, 2, { place, ingredients })).toEqual({ place: at360, ingredientsWord: false });
        },
    );
});
