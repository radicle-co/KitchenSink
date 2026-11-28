/**
 * @module @commise/ui/testing/footer-fit — the smallest `DialogActions` threshold at which a footer's real labels sit on
 * one line each, measured the way `statementActions.fit.test.ts` measures (KTD-3 of the sheet footer plan). jsdom lays
 * nothing out, so a label's width comes from the font in the button label role, grown for a longer translation, and the
 * button's own chrome is added: the web button's `md:px-5` (the wider of the two platforms) and its two 1 px borders,
 * plus a 20 px glyph and the gap beside it. A footer that fits at the web chrome fits on native.
 *
 * Test-only: it reads font files from disk.
 */
import type { DialogActionsShares } from '../dialogActions/props.js';
import { nativeTokens } from '../tokens/native.js';
import type { FooterAction } from './footerFitTypes.js';
import { asLoadedFace, measureTextWidth } from './measureText.js';

/** The closed set `DialogActions` accepts, in px, smallest first. */
export const FOOTER_THRESHOLDS = [400, 440, 600] as const;

/** The label growth a longer translation is allowed before it wraps. */
export const LABEL_GROWTH = 1.35;

const GAP = nativeTokens.spacing[3];
const CHROME = 2 * 20 + 2;
const GLYPH = 20 + nativeTokens.spacing[2];
const { fontFamily, fontSize } = nativeTokens.type.cardTitle;

/** One button's width on one line, in px. Pure. */
export const buttonWidth = ({ label, glyph }: FooterAction, growth: number = LABEL_GROWTH): number =>
    measureTextWidth(label, asLoadedFace(fontFamily), fontSize) * growth + CHROME + (glyph ? GLYPH : 0);

/** Whether every button of a footer holds one line in a row `box` px wide. Pure. */
export const fitsOneLine = (
    actions: readonly FooterAction[],
    shares: DialogActionsShares,
    box: number,
    growth: number = LABEL_GROWTH,
): boolean => {
    const widths = actions.map((action) => buttonWidth(action, growth));

    if (shares === 'equal') {
        return widths.every((width) => width <= (box - GAP * (actions.length - 1)) / actions.length);
    }

    return widths.reduce((sum, width) => sum + width, 0) + GAP * (actions.length - 1) <= box;
};

/** The smallest threshold at which the footer fits one line each, or `null` when none of the three does. Pure. */
export const smallestFit = (
    actions: readonly FooterAction[],
    shares: DialogActionsShares,
    growth: number = LABEL_GROWTH,
): (typeof FOOTER_THRESHOLDS)[number] | null =>
    FOOTER_THRESHOLDS.find((threshold) => fitsOneLine(actions, shares, threshold, growth)) ?? null;
