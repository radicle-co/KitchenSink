import { describe, expect, it } from 'vitest';

import { isNarrowWindow, isShortWindow } from '../shortWindow.js';

describe('isShortWindow', () => {
    it('compares the height with the threshold in rem at the text scale', () => {
        expect(isShortWindow(415, 1, 26)).toBe(true);
        expect(isShortWindow(416, 1, 26)).toBe(false);
        expect(isShortWindow(831, 2, 26)).toBe(true);
        expect(isShortWindow(832, 2, 26)).toBe(false);
    });

    it('takes the caller threshold, so two decisions do not share a number', () => {
        expect(isShortWindow(500, 1, 40)).toBe(true);
        expect(isShortWindow(500, 1, 26)).toBe(false);
    });

    it('stops growing with the text at the 2x cap', () => {
        expect(isShortWindow(800, 3, 26)).toBe(true);
        expect(isShortWindow(840, 3, 26)).toBe(false);
    });
});

describe('isNarrowWindow', () => {
    it.each([
        [1279, 2, true],
        [1280, 2, false],
        [1281, 2, false],
        [1279, 3, true],
        [1280, 3, false],
    ])('a %i wide window at text scale %i is narrower than 40rem: %s', (width, fontScale, narrow) => {
        expect(isNarrowWindow(width, fontScale, 40)).toBe(narrow);
    });
});
