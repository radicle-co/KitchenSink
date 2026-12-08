/**
 * `snackbarLiftOf`: where a snackbar inside an open sheet sits (designer's ruling, M566 group 1; plan
 * `maestroMainFailures-snackbarOverSheet`).
 *
 * The numbers are a device frame, not the code's: iPhone 402x874 (eng14, main de546badc), where the more-actions sheet's
 * Delete row is [16,776][386,824], so the window foot is 874, the bottom inset 34 (874 - 824 - the 16 gap) and the
 * sheet's panel top sits near 40 percent of the screen height (350, so a panel 524 tall). One-line snackbar: 60 tall
 * (centre 794, from the frames of its text and Undo). The tall snackbar is the wrapped message at largest text with Undo
 * on its own row (Luna D79, #409): its height is the largest-text device frame's, see TALL.
 */
import { describe, expect, it } from 'vitest';

import { snackbarLiftOf, type SnackbarLiftInput } from '../snackbarLift.js';

const GAP = 16;
const WINDOW = 874;
const TOP_INSET = 62;
const BOTTOM_INSET = 34;
const PANEL = 524;
const ONE_LINE = 60;
/** The tallest real snackbar: the container at largest text on iOS, [667,824] (eng14), Undo on its own row. */
const TALL = 157;

const menuSheet: SnackbarLiftInput = {
    footerHeight: 0,
    panelHeight: PANEL,
    windowHeight: WINDOW,
    topInset: TOP_INSET,
    bottomInset: BOTTOM_INSET,
    snackbarHeight: ONE_LINE,
    measured: true,
    contentScrolls: false,
};

describe('snackbarLiftOf', () => {
    it('lifts a menu sheet that does not scroll to one gap above the panel top, over the scrim', () => {
        expect(snackbarLiftOf(menuSheet)).toStrictEqual({ kind: 'abovePanel', lift: PANEL + GAP });
    });

    it('keeps one gap above a pinned footer (D78, unchanged)', () => {
        expect(snackbarLiftOf({ ...menuSheet, footerHeight: 92, contentScrolls: true })).toStrictEqual({
            kind: 'aboveFooter',
            lift: 92 + GAP,
        });
    });

    it('keeps one gap above the window foot, inset included, for a sheet whose content scrolls and has no footer', () => {
        expect(snackbarLiftOf({ ...menuSheet, contentScrolls: true })).toStrictEqual({
            kind: 'windowFoot',
            lift: BOTTOM_INSET + GAP,
        });
    });

    // Q1: a pinned footer AND content that does not scroll is the footer case. Checking contentScrolls first would give
    // abovePanel here.
    it('gives the footer case when the sheet has a pinned footer and its content does not scroll', () => {
        expect(snackbarLiftOf({ ...menuSheet, footerHeight: 92, contentScrolls: false })).toStrictEqual({
            kind: 'aboveFooter',
            lift: 92 + GAP,
        });
    });

    // Q3: the three lifts are three distinct values with the other inputs equal, so swapping two kinds fails.
    it('gives three distinct lifts for the three kinds', () => {
        const lifts = [
            snackbarLiftOf({ ...menuSheet, footerHeight: 92 }),
            snackbarLiftOf(menuSheet),
            snackbarLiftOf({ ...menuSheet, contentScrolls: true }),
        ].map((placement) => (placement.kind === 'held' || placement.kind === 'hidden' ? -1 : placement.lift));

        expect(new Set(lifts).size).toBe(3);
        expect(lifts).toStrictEqual([92 + GAP, PANEL + GAP, BOTTOM_INSET + GAP]);
    });

    // Device rows (eng14 frames, containers not text). iOS 402x874 at largest text: panel top 145, so 729 tall; the room
    // above it is 145, and the container needs 157 + 16 + the top inset (54 to 62 proxies): held at either.
    it.each([54, 62])('holds the largest-text iOS snackbar at a top inset of %d', (topInset) => {
        expect(
            snackbarLiftOf({ ...menuSheet, panelHeight: WINDOW - 145, snackbarHeight: 157, topInset }),
        ).toStrictEqual({
            kind: 'held',
        });
    });

    it('does not hold a short snackbar on the same iOS panel: 145 of room holds 60 + 16 + 62', () => {
        expect(snackbarLiftOf({ ...menuSheet, panelHeight: WINDOW - 145 })).toStrictEqual({
            kind: 'abovePanel',
            lift: WINDOW - 145 + GAP,
        });
    });

    // Android at 2.0 (720x1600 px, 2 px per dp): panel top 525.5 dp, container 140 dp, status bar 64 dp: it fits above.
    it('places the Android largest-text snackbar above the panel', () => {
        expect(
            snackbarLiftOf({
                ...menuSheet,
                windowHeight: 800,
                panelHeight: 800 - 525.5,
                snackbarHeight: 140,
                topInset: 64,
            }),
        ).toStrictEqual({ kind: 'abovePanel', lift: 800 - 525.5 + GAP });
    });

    // The sheet has not reported its heights yet: a snackbar already showing waits, unseen, unless a footer decides.
    it('is hidden while the sheet has not reported, and still decided by a pinned footer', () => {
        expect(snackbarLiftOf({ ...menuSheet, measured: false, contentScrolls: true })).toStrictEqual({
            kind: 'hidden',
        });
        expect(snackbarLiftOf({ ...menuSheet, measured: false, footerHeight: 92 }).kind).toBe('aboveFooter');
    });

    // Q2: where the choice needs the snackbar's height (above the panel or the window top) and it is not measured yet, it
    // is hidden, never drawn at a lift of 0. The footer and window-foot cases do not read it, so they do not wait.
    it('is hidden until the snackbar has been measured when the choice needs its height', () => {
        expect(snackbarLiftOf({ ...menuSheet, snackbarHeight: undefined })).toStrictEqual({ kind: 'hidden' });
    });

    it('does not wait for the snackbar to be measured in the footer and window-foot cases', () => {
        expect(snackbarLiftOf({ ...menuSheet, footerHeight: 92, snackbarHeight: undefined }).kind).toBe('aboveFooter');
        expect(snackbarLiftOf({ ...menuSheet, contentScrolls: true, snackbarHeight: undefined }).kind).toBe(
            'windowFoot',
        );
    });

    // With the bottom inset the only input that changes, the window-foot lift follows it (a dropped inset fails here).
    it('adds the bottom inset to the window-foot lift, and only there', () => {
        const scrolling = { ...menuSheet, contentScrolls: true };

        expect(snackbarLiftOf({ ...scrolling, bottomInset: 0 })).toStrictEqual({ kind: 'windowFoot', lift: GAP });
        expect(snackbarLiftOf({ ...scrolling, bottomInset: 20 })).toStrictEqual({ kind: 'windowFoot', lift: 20 + GAP });
        expect(snackbarLiftOf({ ...menuSheet, bottomInset: 0 })).toStrictEqual(snackbarLiftOf(menuSheet));
    });

    // The boundary: space above the panel = snackbar + gap + top inset fits; one dp less is held,
    // never to the window foot (G2).
    describe.each([
        ['one-line', ONE_LINE],
        ['tall (largest text, D79 #409)', TALL],
    ])('the fall-back boundary with the %s snackbar', (_name, snackbarHeight) => {
        const panelHeightAtBoundary = WINDOW - (snackbarHeight + GAP + TOP_INSET);

        it('fits above the panel when the space above it is exactly the snackbar, a gap and the top inset', () => {
            expect(snackbarLiftOf({ ...menuSheet, snackbarHeight, panelHeight: panelHeightAtBoundary })).toStrictEqual({
                kind: 'abovePanel',
                lift: panelHeightAtBoundary + GAP,
            });
        });

        it('is held when the space is one dp short: no position, never the window foot', () => {
            expect(
                snackbarLiftOf({ ...menuSheet, snackbarHeight, panelHeight: panelHeightAtBoundary + 1 }),
            ).toStrictEqual({ kind: 'held' });
        });
    });
});
