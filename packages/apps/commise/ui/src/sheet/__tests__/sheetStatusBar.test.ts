/**
 * The status bar icons over a full-screen sheet (#708, decisions/0174). Mutation lens: swapped styles, or a style for
 * `paper` or `canvas`, which would override the app's own `auto` style, each fail a row.
 */
import { describe, expect, it } from 'vitest';

import { sheetBarStyle } from '../sheetStatusBar.js';

describe('sheetBarStyle', () => {
    it.each([
        { tone: 'paper', scheme: 'light', style: undefined },
        { tone: 'paper', scheme: 'dark', style: undefined },
        { tone: 'canvas', scheme: 'light', style: undefined },
        { tone: 'canvas', scheme: 'dark', style: undefined },
        { tone: 'inverse', scheme: 'light', style: 'light-content' },
        { tone: 'inverse', scheme: 'dark', style: 'dark-content' },
    ] as const)('a $tone sheet in the $scheme scheme gives $style', ({ tone, scheme, style }) => {
        expect(sheetBarStyle(tone, scheme)).toBe(style);
    });
});
