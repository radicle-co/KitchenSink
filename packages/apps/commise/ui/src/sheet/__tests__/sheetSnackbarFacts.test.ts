/** `sheetFactsOf`: what a sheet tells the snackbar outlet, from the heights its panel measured. */
import { describe, expect, it } from 'vitest';

import { NO_MEASURES, sheetFactsOf } from '../sheetSnackbarFacts.js';

const measured = { footerHeight: 0, panelHeight: 524, contentHeight: 400, viewportHeight: 400 };

describe('sheetFactsOf', () => {
    it('reports the panel and footer heights as measured, inset included', () => {
        expect(sheetFactsOf({ ...measured, footerHeight: 92 })).toStrictEqual({
            footerHeight: 92,
            panelHeight: 524,
            contentScrolls: false,
        });
    });

    it('says the content scrolls when it is taller than the region by more than the rounding tolerance', () => {
        expect(sheetFactsOf({ ...measured, contentHeight: 402 }).contentScrolls).toBe(true);
        expect(sheetFactsOf({ ...measured, contentHeight: 401 }).contentScrolls).toBe(false);
    });

    // Until the panel has measured, the window foot (the placement before this existed) holds.
    it('says the content scrolls until the panel and the region have both been measured', () => {
        expect(sheetFactsOf(NO_MEASURES).contentScrolls).toBe(true);
        expect(sheetFactsOf({ ...measured, panelHeight: 0 }).contentScrolls).toBe(true);
        expect(sheetFactsOf({ ...measured, viewportHeight: 0 }).contentScrolls).toBe(true);
    });
});
