import { describe, expect, it } from 'vitest';

import { routeSegmentClass, segmentClass, trackClass } from '../segmentClass.js';

/**
 * A segment's pill is 36 px inside the track's 4 px padding and taps across the track's whole 44 px through a
 * transparent overlay. The pill carries a 1 px border, and an absolutely placed overlay is offset from the PADDING box,
 * inside that border: `-inset-y-1` (4 px) therefore reached only 36 - 2 + 8 = 42 px, and a browser measured 43
 * (`recipeHomeResponsive.spec.ts`, "tapping the Collections segment sits AT the 44px floor"). The overlay must reach
 * past the border as well: 4 px of padding + 1 px of border. Mutation lens: restore `-inset-y-1` and both rows fail.
 */
describe('a segment’s tap overlay', () => {
    it.each([
        ['a view segment', segmentClass(false)],
        ['the current view segment', segmentClass(true)],
        ['a route segment', routeSegmentClass(false)],
        ['the current route segment', routeSegmentClass(true)],
    ])('%s reaches past the track padding and its own border', (_shape, classes) => {
        const tokens = classes.split(/\s+/u);

        expect(tokens).toContain('before:-inset-y-[5px]');
        expect(tokens).not.toContain('before:-inset-y-1');
    });
});

/**
 * #588: at large text the route track wraps its links and stacks them, the icon-only track goes to the end of its own
 * line, and the adaptive track draws a rounded rectangle (half its min-h-11: a pill at the 44 px default height)
 * instead of a
 * stadium. These prove the tokens exist; `toolbarReflow.spec.ts` proves the layout. Mutation lens: put `rounded-full`
 * back on the adaptive track, or drop `flex-wrap` or `ms-auto`, and a row fails.
 */
describe('the reflow tokens (#588)', () => {
    const tokens = (classes: string): string[] => classes.split(/\s+/u);

    it('the adaptive track wraps and carries the half-height radius, not a pill', () => {
        const adaptive = tokens(trackClass('adaptive'));

        expect(adaptive).toContain('flex-wrap');
        expect(adaptive).toContain('rounded-[calc(var(--spacing)*5.5)]');
        expect(adaptive).not.toContain('rounded-full');
    });

    it('the content track moves to the end of its line', () => {
        const content = tokens(trackClass('content'));

        expect(content).toContain('ms-auto');
        expect(content).toContain('rounded-full');
    });

    it('the share track keeps its pill and does not wrap', () => {
        const share = tokens(trackClass('share'));

        expect(share).toContain('rounded-full');
        expect(share).not.toContain('flex-wrap');
    });

    it('the adaptive route segment centres a wrapped label and keeps its pill; the share one does not centre', () => {
        const adaptive = tokens(routeSegmentClass(false, 'adaptive'));

        expect(adaptive).toContain('text-center');
        expect(adaptive).toContain('rounded-full');
        expect(tokens(routeSegmentClass(false, 'share'))).not.toContain('text-center');
    });
});
