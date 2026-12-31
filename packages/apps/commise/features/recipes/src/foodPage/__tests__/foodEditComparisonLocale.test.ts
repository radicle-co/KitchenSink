/** The food page shows its figures in the format tag's own form (U12 S4, po 2026-12-11): display only, no parsing. */
import { describe, expect, it } from 'vitest';

import { figureText } from '../foodEditComparison.js';

describe('figureText by format tag', () => {
    it.each([
        [3.5, 'en-US', '3.5'],
        [3.5, 'en-DE', '3,5'],
        [1234.567, 'en-DE', '1.234,57'],
        [1234.567, 'en-US', '1,234.57'],
        [120, 'en-DE', '120'],
        [0.333, 'en-GB', '0.33'],
    ] as const)('shows %s under %s as %s, two decimals at most', (amount, tag, expected) => {
        expect(figureText(amount, tag)).toBe(expected);
    });
});
