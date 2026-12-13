import { describe, expect, it } from 'vitest';

import { SHORT_WIDE_BELOW_REM, isShortWide } from '../shortWide.js';

describe('isShortWide', () => {
    it('names the threshold once, in rem', () => {
        expect(SHORT_WIDE_BELOW_REM).toBe(26);
    });

    it('is true for a phone held sideways at the default text size', () => {
        expect(isShortWide(844, 390, 1)).toBe(true);
        expect(isShortWide(568, 320, 1)).toBe(true);
    });

    it('is false for a desktop or a tablet window at the default text size', () => {
        expect(isShortWide(1280, 800, 1)).toBe(false);
        expect(isShortWide(1024, 768, 1)).toBe(false);
    });

    it('goes true when text growth runs the height out: 1280x800 at 200%', () => {
        expect(isShortWide(1280, 800, 2)).toBe(true);
    });

    it('is false for a window that is not wider than tall, whatever the text size', () => {
        expect(isShortWide(390, 844, 2)).toBe(false);
        expect(isShortWide(600, 600, 2)).toBe(false);
    });

    it('stops growing with the text at the 2x cap', () => {
        expect(isShortWide(1280, 800, 3)).toBe(true);
        expect(isShortWide(1280, 840, 3)).toBe(false);
    });

    it('compares strictly below the threshold', () => {
        expect(isShortWide(900, 416, 1)).toBe(false);
        expect(isShortWide(900, 415, 1)).toBe(true);
    });
});
