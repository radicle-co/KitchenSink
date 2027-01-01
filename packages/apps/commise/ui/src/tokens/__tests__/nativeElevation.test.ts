/**
 * Android elevation by LEVEL, not by shadow offset (`docs/design/uiOverhaul/buildSpec.md` §1.6).
 *
 * Android ignores `shadowOffset`/`shadowRadius`/`shadowOpacity`: it draws its own ambient and key shadows from
 * `elevation` alone, in dp, darker the higher the number. The projection used to copy each spec's `offsetY` into
 * `elevation`, so `md` (offset 4) and `xl` (offset 20) painted a 4 dp and a 20 dp Material shadow — the dark halo
 * around every Android card. The level map is the spec's own: one meaning per level, small numbers.
 *
 * iOS keeps the composed shadow, so the iOS half is asserted unchanged.
 *
 * Mutation lens: restore `elevation: spec.offsetY` and the level rows fail (`md` reads 4, `xl` 20, `glow` 0 survives
 * by coincidence, which is why the map is asserted whole).
 */
import { describe, expect, it } from 'vitest';

import { nativeTokens } from '../native.js';
import { elevation } from '../scale.js';

describe('nativeTokens.elevation — Android elevation by level', () => {
    it('maps each level to the spec’s elevation', () => {
        const levels = Object.fromEntries(
            Object.entries(nativeTokens.elevation).map(([level, shadow]) => [level, shadow.elevation]),
        );

        expect(levels).toEqual({ sm: 1, md: 2, lg: 3, xl: 6, glow: 0, up: 0, edge: 2 });
    });

    it('casts the dock’s shadow upwards, from the design’s last layer', () => {
        expect(nativeTokens.elevation.up).toMatchObject({
            shadowOffset: { width: 0, height: -8 },
            shadowRadius: 26,
            shadowOpacity: 0.13,
        });
    });

    it('no longer reads the elevation off the shadow’s vertical offset', () => {
        expect(nativeTokens.elevation.lg.elevation).not.toBe(elevation.lg[elevation.lg.length - 1].offsetY);
        expect(nativeTokens.elevation.xl.elevation).not.toBe(elevation.xl[0].offsetY);
    });

    it('rises with the level, so a higher surface always reads as higher', () => {
        const { sm, md, lg, xl } = nativeTokens.elevation;

        expect(sm.elevation).toBeLessThan(md.elevation);
        expect(md.elevation).toBeLessThan(lg.elevation);
        expect(lg.elevation).toBeLessThan(xl.elevation);
    });

    // REWRITTEN for the redesign: `lg` is a two-layer web shadow, and a view has one shadow, so iOS takes the last (diffuse) layer.
    it('keeps the iOS shadow composed from the spec’s last layer', () => {
        const layer = elevation.lg[elevation.lg.length - 1];

        expect(nativeTokens.elevation.lg).toMatchObject({
            shadowOffset: { width: layer.offsetX, height: layer.offsetY },
            shadowRadius: layer.blur,
            shadowOpacity: layer.opacity,
        });
    });
});
