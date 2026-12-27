import { describe, expect, it } from 'vitest';

import { isShortWindow } from '../shortWindow.js';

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
