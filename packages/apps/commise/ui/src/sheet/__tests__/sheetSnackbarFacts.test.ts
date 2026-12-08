/** `sheetFactsOf`: what a sheet tells the snackbar outlet, from the heights its panel measured. */
import { describe, expect, it } from 'vitest';

import { NO_MEASURES, sheetFactsOf } from '../sheetSnackbarFacts.js';

const measured = { footerHeight: 0, panelHeight: 524, contentHeight: 400, viewportHeight: 400 };

describe('sheetFactsOf', () => {
    it('reports the panel and footer heights as measured, inset included', () => {
        expect(sheetFactsOf({ ...measured, footerHeight: 92 })).toStrictEqual({
            footerHeight: 92,
            panelHeight: 524,
            measured: true,
            contentScrolls: false,
        });
    });

    it('says the content scrolls when it is taller than the region by more than the rounding tolerance', () => {
        expect(sheetFactsOf({ ...measured, contentHeight: 402 }).contentScrolls).toBe(true);
        expect(sheetFactsOf({ ...measured, contentHeight: 401 }).contentScrolls).toBe(false);
    });

    // Until the panel and the scroll region have both reported, the sheet is not measured: the policy waits.
    it('is not measured until the panel and the region have both reported', () => {
        expect(sheetFactsOf(NO_MEASURES).measured).toBe(false);
        expect(sheetFactsOf({ ...measured, panelHeight: 0 }).measured).toBe(false);
        expect(sheetFactsOf({ ...measured, viewportHeight: 0 }).measured).toBe(false);
    });

    // `KeyboardLift` pads the panel by the keyboard, so its bottom is not the window foot: no place above the panel.
    it('reports a measured, scrolling sheet with no panel while the keyboard is up, so the window foot holds', () => {
        expect(sheetFactsOf(measured, true)).toStrictEqual({
            footerHeight: 0,
            panelHeight: 0,
            measured: true,
            contentScrolls: true,
        });
        expect(sheetFactsOf({ ...measured, footerHeight: 92 }, true).footerHeight).toBe(92);
    });
});
