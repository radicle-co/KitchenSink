/**
 * @module @commise/ui/testing/footer-fit — the width of a footer button and the smallest `DialogActions` threshold at
 * which a footer's real labels sit on one line each (KTD-3 of the sheet footer plan). jsdom lays nothing out, so a
 * label's width comes from the font in the button label role, grown for a longer translation, and the button's own
 * chrome is added: the platform's inline padding and two 1 px borders, plus a 20 px glyph and the gap beside it. The
 * footer thresholds use the web chrome, the wider of the two, so a footer that fits there fits on native.
 *
 * Test-only: it reads font files from disk.
 */
import type { DialogActionsShares, DialogActionsSideBySideFrom } from '../dialogActions/props.js';
import { nativeTokens } from '../tokens/native.js';
import { nativeButtonChrome } from '../button/nativeChrome.js';
import type { FooterAction } from './footerFitTypes.js';
import { asLoadedFace, measureTextWidth } from './measureText.js';

/** The closed set `DialogActions` accepts, in px, smallest first. */
export const FOOTER_THRESHOLDS = [400, 440, 600] as const satisfies readonly DialogActionsSideBySideFrom[];

/** The label growth a longer translation is allowed before it wraps. */
const LABEL_GROWTH = 1.35;

const GAP = nativeTokens.spacing[3];

/** The web button's chrome: `md:px-5`, 20 px each side, and the two 1 px borders. */
export const WEB_CHROME = 2 * 20 + 2;

/** The native button's chrome without a glyph: its padding and its outline. */
export const NATIVE_CHROME = nativeButtonChrome({ icon: false, outlined: true }, 1);
/** The glyph and its gap, which web and native draw alike. */
const GLYPH = nativeButtonChrome({ icon: true, outlined: true }, 1) - NATIVE_CHROME;
const { fontFamily, fontSize } = nativeTokens.type.cardTitle;

/** One button's width on one line, in px, its label grown by `growth` and wearing one platform's `chrome`. Pure. */
export const buttonWidth = (
    { label, glyph }: FooterAction,
    growth: number = LABEL_GROWTH,
    chrome: number = WEB_CHROME,
): number => measureTextWidth(label, asLoadedFace(fontFamily), fontSize) * growth + chrome + (glyph ? GLYPH : 0);

/** Whether every button of a footer holds one line in a row `box` px wide. Pure. */
const fitsOneLine = (actions: readonly FooterAction[], shares: DialogActionsShares, box: number): boolean => {
    const widths = actions.map((action) => buttonWidth(action));

    if (shares === 'equal') {
        return widths.every((width) => width <= (box - GAP * (actions.length - 1)) / actions.length);
    }

    return widths.reduce((sum, width) => sum + width, 0) + GAP * (actions.length - 1) <= box;
};

/** The smallest threshold at which the footer fits one line each, or `null` when none of the three does. Pure. */
export const smallestFit = (
    actions: readonly FooterAction[],
    shares: DialogActionsShares,
): DialogActionsSideBySideFrom | null =>
    FOOTER_THRESHOLDS.find((threshold) => fitsOneLine(actions, shares, threshold)) ?? null;
