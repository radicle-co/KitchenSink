/**
 * Each recipe sheet footer on `DialogActions` holds one line per label at its measured threshold (KTD-3 of the sheet
 * footer plan, C2): the smallest of 400, 440 and 600 at which the footer's longest real label pair fits at +35%,
 * measured per half under `equal` and per pair under `content`, with the button label role, at the footer's one button
 * size. `smallestFit` must also fail one step lower, so lowering a threshold fails here and so does a label that
 * outgrows it.
 */
import { describe, expect, it } from 'vitest';

import { FOOTER_THRESHOLDS, smallestFit } from '@commise/ui/testing/footer-fit';

import { RECIPE_FOOTERS } from './sheetFooterFit.js';

describe('recipe sheet footers fit one line per label at their threshold', () => {
    it.each(Object.entries(RECIPE_FOOTERS))('%s sits on the smallest threshold that fits at +35%', (_name, footer) => {
        expect(smallestFit(footer.actions, footer.shares)).toBe(footer.sideBySideFrom);
    });

    it('measures a real label: the widest pair needs more than the narrowest threshold', () => {
        expect(smallestFit(RECIPE_FOOTERS.privateFoodsRefusal.actions, 'content')).toBeGreaterThan(
            FOOTER_THRESHOLDS[0],
        );
    });
});
