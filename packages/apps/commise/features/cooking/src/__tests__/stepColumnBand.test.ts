/**
 * The band the cooking snackbar fills when two panes draw: the step column's foot, capped at 27.5rem and kept inside
 * a rem gutter on each side. Mutation lens: a dropped cap, a dropped or fixed-px gutter, a `twoPane` that is ignored,
 * a band centred on the viewport, and a band that is the whole two-pane layout each fail a row here.
 */
import { describe, expect, it } from 'vitest';

import { stepColumnBandOf } from '../stepColumnBand.js';

const WHOLE = { left: 0, right: 0 };

/** The width of the box the host's `px-4` padding leaves the bar: the stated band less a gutter each side. */
const barWidth = (viewportWidth: number, band: { left: number; right: number }, remPx: number): number =>
    viewportWidth - band.left - band.right - 2 * remPx;

describe('stepColumnBandOf', () => {
    it('states the whole viewport when one pane draws', () => {
        expect(
            stepColumnBandOf({ footLeft: 300, footWidth: 680, viewportWidth: 1280, remPx: 16, twoPane: false }),
        ).toEqual(WHOLE);
    });

    it('states the whole viewport when there is no foot', () => {
        expect(stepColumnBandOf({ footLeft: 0, footWidth: 0, viewportWidth: 1280, remPx: 16, twoPane: true })).toEqual(
            WHOLE,
        );
    });

    it('caps the bar at 27.5rem over a wide column, centred on the foot', () => {
        const band = stepColumnBandOf({ footLeft: 450, footWidth: 680, viewportWidth: 1280, remPx: 16, twoPane: true });

        expect(band).toEqual({ left: 554, right: 254 });
        expect(barWidth(1280, band, 16)).toBe(440);
    });

    it('keeps the bar inside the column gutters when the column is narrow', () => {
        const band = stepColumnBandOf({ footLeft: 500, footWidth: 400, viewportWidth: 1000, remPx: 16, twoPane: true });

        expect(band).toEqual({ left: 500, right: 100 });
        expect(barWidth(1000, band, 16)).toBe(368);
    });

    it('scales the cap and the gutter with the rem at a larger default text size', () => {
        const wide = stepColumnBandOf({ footLeft: 450, footWidth: 680, viewportWidth: 1700, remPx: 20, twoPane: true });
        const narrow = stepColumnBandOf({
            footLeft: 500,
            footWidth: 400,
            viewportWidth: 1000,
            remPx: 20,
            twoPane: true,
        });

        expect(barWidth(1700, wide, 20)).toBe(550);
        expect(barWidth(1000, narrow, 20)).toBe(360);
    });

    it('never states a negative offset', () => {
        const band = stepColumnBandOf({ footLeft: -100, footWidth: 200, viewportWidth: 100, remPx: 16, twoPane: true });

        expect(band.left).toBeGreaterThanOrEqual(0);
        expect(band.right).toBeGreaterThanOrEqual(0);
    });
});
