/**
 * An ARITHMETIC guard for the phone alarm's height budget at the largest text (CL-707): the words region left by the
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

import { mediumSecondaryButtonHeight } from '../../button/mediumSecondaryButtonHeight.native.js';
import { BUTTON_LABEL_ROLE } from '../../button/props.js';
import { BUTTON_PILL_PADDING_VERTICAL } from '../../button/surfacePaint.native.js';
import { visualHeightOf } from '../../button/visualHeight.native.js';
import { scaledTypeSize } from '../../text/scaledType.js';
import { nativeTokens } from '../../tokens/native.js';
import { isAlarmShort, isAlarmTwoColumn } from '../alarmTwoColumn.js';

const LARGEST = 2;
const GAP = nativeTokens.spacing[4];
const TITLE_GAP = nativeTokens.spacing[2];
/** The full-screen sheet's own padding, top and bottom together. */
const SHEET_PADDING = 2 * GAP;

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
    const usable = window.height - window.safeTop - window.safeBottom - SHEET_PADDING;
    // The primary Stop draws no outline: its height is its visual height, or its padded label line when taller.
    const stop = Math.max(
        visualHeightOf('lg'),
        2 * BUTTON_PILL_PADDING_VERTICAL + scaledTypeSize(BUTTON_LABEL_ROLE, LARGEST).lineHeight,
    );
    const add = mediumSecondaryButtonHeight(LARGEST);
    // One column: Stop and both add buttons stay fixed under the words. Two columns: the words have their own.
    const words = isAlarmTwoColumn(window.width, window.height, LARGEST)
        ? usable
        : usable - stop - GAP - add - GAP - add - GAP;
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
        expect(quoteLines(window, 1)).toBeGreaterThanOrEqual(2);
    });

    it('keeps two quote lines on the 568 pt iPhone under a two-line timer name too (plan 0016 AE8)', () => {
        expect(quoteLines(ZOOMED_SE, 2)).toBeGreaterThanOrEqual(2);
    });
});
