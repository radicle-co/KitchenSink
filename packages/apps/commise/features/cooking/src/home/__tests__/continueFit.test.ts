import { labelWidth } from '@commise/ui/label-fit';
import { describe, expect, it } from 'vitest';

import { homeResumeMessages } from '../messages.js';

/** The card width, in rem, from which the web card shows the full words (`@[15rem]` in `ResumeCardParts`). */
const FULL_FROM_REM = 15;

/** Beside the button's own box: the footer's margins, the button's padding (the wider window's), its glyph and gap. */
const MARGINS = 20;
const WIDE_PADDING = 40;
const NARROW_PADDING = 24;
const GLYPH_AND_GAP = 28;

const LOCALES = Object.entries(homeResumeMessages).flatMap(([locale, copy]) =>
    copy === undefined ? [] : [[locale, copy] as const],
);

describe('the words of "Continue cooking" on a web card (D5)', () => {
    it.each(LOCALES)('fit where they show (%s)', (_locale, copy) => {
        const room = FULL_FROM_REM * 16 - MARGINS - WIDE_PADDING - GLYPH_AND_GAP;

        expect(labelWidth(copy.continueCooking, 'interSemibold', 16)).toBeLessThanOrEqual(room);
    });

    it.each(LOCALES)('fit in their short form on a card 264 wide at 200% text (%s)', (_locale, copy) => {
        // The card's own padding is 12, and it does not grow; the footer margins and button padding do.
        const room = 264 - 12 - MARGINS - NARROW_PADDING * 2;

        expect(labelWidth(copy.continueShort, 'interSemibold', 32)).toBeLessThanOrEqual(room);
    });
});
