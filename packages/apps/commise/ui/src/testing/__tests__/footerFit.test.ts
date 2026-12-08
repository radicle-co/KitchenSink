/**
 * `footerFit` decides the smallest `DialogActions` threshold at which a footer's real labels each hold one line. The
 * sheet footer fit suites lean on it, so these rows hold the measure itself: the two chromes, the glyph and growth
 * terms, and the two share rules ("content" sums the buttons, "equal" gives each the same slot) at their boundaries.
 * A footer fit suite can only be as strong as the oracle under it.
 */
import { describe, expect, it } from 'vitest';

import { nativeTokens } from '../../tokens/native.js';
import { buttonWidth, FOOTER_THRESHOLDS, NATIVE_CHROME, smallestFit, WEB_CHROME } from '../footerFit.js';
import type { FooterAction } from '../footerFitTypes.js';

const GAP = nativeTokens.spacing[3];
const GLYPH = 20 + nativeTokens.spacing[2];

const action = (label: string, glyph = false): FooterAction => ({ label, glyph });
const widthOf = (label: string): number => buttonWidth(action(label));

/** A label of 'W's and 'i's whose button is wider than `above` and at most `upTo`, found by search. */
const labelBetween = (above: number, upTo: number): string => {
    for (let wide = 0; wide <= 30; wide += 1) {
        for (let narrow = 0; narrow <= 60; narrow += 1) {
            const label = 'W'.repeat(wide) + 'i'.repeat(narrow);

            if (label !== '' && widthOf(label) > above && widthOf(label) <= upTo) {
                return label;
            }
        }
    }

    throw new Error(`no label gives a button wider than ${String(above)} and at most ${String(upTo)} px`);
};

describe('the footer chromes', () => {
    it('is 20 px of padding each side and two borders on the web', () => {
        expect(WEB_CHROME).toBe(42);
    });

    it('is the native padding each side and two borders on a phone', () => {
        expect(NATIVE_CHROME).toBe(2 * GAP + 2);
        expect(NATIVE_CHROME).toBe(26);
    });
});

describe('buttonWidth', () => {
    it('adds the glyph and the gap beside it, and nothing else', () => {
        expect(buttonWidth(action('Save', true)) - buttonWidth(action('Save'))).toBe(GLYPH);
    });

    it('scales the label by the growth and leaves the chrome alone', () => {
        const base = buttonWidth(action('Save recipe'), 1, WEB_CHROME) - WEB_CHROME;

        expect(buttonWidth(action('Save recipe'), 2, WEB_CHROME) - WEB_CHROME).toBeCloseTo(base * 2, 6);
    });

    it('wears the chrome it is given', () => {
        expect(buttonWidth(action('Save'), 1.35, 50) - buttonWidth(action('Save'), 1.35, 10)).toBe(40);
    });

    it('grows with the label', () => {
        expect(widthOf('Save changes now')).toBeGreaterThan(widthOf('Save'));
    });
});

describe('smallestFit', () => {
    it('offers the three thresholds smallest first', () => {
        expect(FOOTER_THRESHOLDS).toEqual([400, 440, 600]);
    });

    it('fits two short buttons at the smallest threshold under either share rule', () => {
        const pair = [action('Cancel'), action('Save')];

        expect(smallestFit(pair, 'content')).toBe(400);
        expect(smallestFit(pair, 'equal')).toBe(400);
    });

    it('gives an equal footer the same slot for each button, so one long label pushes it up a threshold', () => {
        // Each slot at 400 is (400 - GAP) / 2. This label is wider than that slot, and a short one beside it leaves
        // the sum of the two well inside 400, so only the equal-share rule sends the footer to 440.
        const long = labelBetween((400 - GAP) / 2, (400 - GAP) / 2 + 6);
        const footer = [action('i'), action(long)];

        expect(smallestFit(footer, 'content')).toBe(400);
        expect(smallestFit(footer, 'equal')).toBe(440);
    });

    it('takes the gap out of the slots of an equal footer, no more and no less', () => {
        // Wider than the slot at 400 by a hair, yet within box / 2: a rule that forgot the gap would accept it at 400.
        const label = labelBetween((400 - GAP) / 2, 400 / 2);

        expect(smallestFit([action(label), action('i')], 'equal')).toBe(440);
    });

    it('takes out exactly one gap for two equal buttons: a label that fills its slot at 400 stays there', () => {
        // Inside the slot (400 - GAP) / 2 but wider than a slot with an extra gap taken out, so a rule that takes out
        // too many gaps sends the footer up to 440.
        const label = labelBetween((400 - 3 * GAP) / 2, (400 - GAP) / 2);

        expect(smallestFit([action('i'), action(label)], 'equal')).toBe(400);
    });

    it('finds no threshold for an equal footer whose widest button is wider than half of 600', () => {
        const wide = labelBetween((600 - GAP) / 2, 600 - widthOf('i') - GAP);
        const footer = [action('i'), action(wide)];

        expect(smallestFit(footer, 'content')).not.toBeNull();
        expect(smallestFit(footer, 'equal')).toBeNull();
    });

    it('counts one gap for each pair of neighbours in a content footer', () => {
        // The three buttons plus ONE gap fit in 400 and plus TWO do not, so the footer needs 440.
        const first = action('Cancel');
        const second = action('Save');
        const rest = buttonWidth(first) + buttonWidth(second);
        const third = action(labelBetween(400 - 2 * GAP - rest, 400 - GAP - rest));

        expect(smallestFit([first, second, third], 'content')).toBe(440);
    });

    it('counts exactly one gap between two content buttons and two between three', () => {
        const short = action('i');
        const pairLabel = labelBetween(400 - 2 * GAP - widthOf('i'), 400 - GAP - widthOf('i'));
        const trioLabel = labelBetween(400 - 3 * GAP - 2 * widthOf('i'), 400 - 2 * GAP - 2 * widthOf('i'));

        expect(smallestFit([short, action(pairLabel)], 'content')).toBe(400);
        expect(smallestFit([short, short, action(trioLabel)], 'content')).toBe(400);
    });

    it('takes two gaps out of the slots of a three-button equal footer', () => {
        const label = labelBetween((400 - 2 * GAP) / 3, (400 - GAP) / 3);

        expect(smallestFit([action(label), action('i'), action('i')], 'equal')).toBe(440);
    });

    it('keeps a two-label equal footer at 600 when each label fits half of 600', () => {
        const label = labelBetween((440 - GAP) / 2, (600 - GAP) / 2);

        expect(smallestFit([action(label), action(label)], 'equal')).toBe(600);
    });

    it('returns null when no threshold of the three holds the content footer', () => {
        expect(smallestFit([action('W'.repeat(25)), action('W'.repeat(25))], 'content')).toBeNull();
    });

    it('measures a glyph button wider than the same label without one', () => {
        const label = labelBetween((400 - GAP) / 2 - GLYPH, (400 - GAP) / 2);

        expect(smallestFit([action(label), action('i')], 'equal')).toBe(400);
        expect(smallestFit([action(label, true), action('i')], 'equal')).toBe(440);
    });
});
