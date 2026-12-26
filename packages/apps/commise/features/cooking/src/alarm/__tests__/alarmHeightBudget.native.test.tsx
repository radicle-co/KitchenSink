/**
 * An ARITHMETIC guard for the height budget of `CookingAlarm.native` at the largest text (CL-707): the words region left by the
 * buttons must hold the headline, the timer's name and two quote lines. It reads the Buttons' and the type scale's own
 * geometry, so a taller button or a larger line reddens it. It is not proof of the layout: no layout engine runs here,
 * and the safe-area and padding inputs are named by hand.
 */
import { PixelRatio } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return { ...actual, Platform: { ...actual.Platform, OS: 'ios' } };
});

import { FONT_SCALE_CAP } from '@commise/ui/font-scale-cap';
import { SHEET_PADDING } from '@commise/ui/full-screen-sheet';
import {
    isAlarmShort,
    isAlarmTwoColumn,
    isSideBySide,
    largePrimaryButtonHeight,
    mediumSecondaryButtonHeight,
    NATIVE_DIALOG_ACTION_GAP,
} from '@commise/ui/layout';
import { scaledTypeSize } from '@commise/ui/scaled-type';
import { nativeTokens } from '@commise/ui/native';

const LARGEST = FONT_SCALE_CAP;
/** The `sideBySideFrom` the alarm gives its add buttons. */
const ADD_ROW_FROM = 400;
/** `$4` and `$2`, the gaps `CookingAlarm.native` sets. */
const GAP = nativeTokens.spacing[4];
const TITLE_GAP = nativeTokens.spacing[2];

interface Window {
    readonly width: number;
    readonly height: number;
    readonly safeTop: number;
    readonly safeBottom: number;
    readonly headlineLines: number;
}

const ZOOMED_SE: Window = { width: 320, height: 568, safeTop: 20, safeBottom: 0, headlineLines: 2 };

/** The words region, and the quote lines it shows on open under the headline and the name. */
function quoteLines(window: Window, labelLines: number): number {
    const usable = window.height - window.safeTop - window.safeBottom - 2 * SHEET_PADDING;
    const stop = largePrimaryButtonHeight(LARGEST);
    const add = mediumSecondaryButtonHeight(LARGEST);
    // One column: Stop and both stacked add buttons stay fixed under the words. Two columns: the words have their own.
    const words = isAlarmTwoColumn(window.width, window.height, LARGEST)
        ? usable
        : usable - GAP - stop - GAP - (add + NATIVE_DIALOG_ACTION_GAP + add);
    const headline = window.headlineLines * scaledTypeSize('sectionTitle', LARGEST).lineHeight;
    const label = labelLines * scaledTypeSize('meta', LARGEST).lineHeight;

    return (words - headline - TITLE_GAP - label - GAP) / scaledTypeSize('body', LARGEST).lineHeight;
}

beforeEach(() => {
    vi.spyOn(PixelRatio, 'get').mockReturnValue(3);
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('the alarm height budget at the largest text (arithmetic guard)', () => {
    it.each<[string, Window]>([
        ['a zoomed iPhone SE', ZOOMED_SE],
        ['an iPhone SE', { width: 375, height: 667, safeTop: 20, safeBottom: 0, headlineLines: 1 }],
        ['a 360x640 Android phone', { width: 360, height: 640, safeTop: 24, safeBottom: 48, headlineLines: 2 }],
        ['an iPhone 17 held sideways', { width: 874, height: 402, safeTop: 0, safeBottom: 21, headlineLines: 2 }],
        [
            'a 360x640 Android phone held sideways',
            { width: 640, height: 360, safeTop: 24, safeBottom: 0, headlineLines: 2 },
        ],
    ])('%s is short and keeps two quote lines under a one-line timer name', (_name, window) => {
        expect(isAlarmShort(window.height, LARGEST)).toBe(true);

        // The one-column arithmetic stacks the two add buttons: the sheet's content is too narrow for a row.
        if (!isAlarmTwoColumn(window.width, window.height, LARGEST)) {
            expect(isSideBySide(window.width - 2 * SHEET_PADDING, ADD_ROW_FROM, LARGEST)).toBe(false);
        }

        expect(quoteLines(window, 1)).toBeGreaterThanOrEqual(2);
    });

    it('keeps two quote lines on the 568 pt iPhone under a two-line timer name too (plan 0016 AE8)', () => {
        expect(quoteLines(ZOOMED_SE, 2)).toBeGreaterThanOrEqual(2);
    });
});
