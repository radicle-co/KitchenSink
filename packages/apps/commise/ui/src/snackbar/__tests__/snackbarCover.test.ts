/**
 * The snackbar cover rules (plan 0014 U1, #642): the padding the bar occupies and whether it covers a box.
 *
 * Mutation lens: drop the empty-bar case, test y only, or count touching edges, and a test below fails.
 */
import { describe, expect, it } from 'vitest';

import { FOCUS_RING_CLASS } from '../../focusRing/focusRingClass.js';
import { blockOf, coveredByBar, type CoverRect } from '../snackbarCover.js';
import { SNACKBAR_GAP } from '../props.js';

const bar: CoverRect = { top: 500, bottom: 560, left: 16, right: 366 };
const box = (edges: Partial<CoverRect>): CoverRect => ({ top: 480, bottom: 520, left: 20, right: 120, ...edges });

describe('blockOf', () => {
    it('is nothing for an empty region', () => {
        expect(blockOf(0)).toBe(0);
    });

    it('is the bar, the gap under it, and the focus ring with the 8 px house gap above it', () => {
        expect(blockOf(60)).toBe(60 + SNACKBAR_GAP + 12);
    });

    it('clears the ring the focus recipe draws', () => {
        const tokens = FOCUS_RING_CLASS.offset.split(/\s+/u);
        const widthOf = (prefix: string): number =>
            Number(
                tokens
                    .find((token) => new RegExp(`^focus-visible:${prefix}-\\d+$`, 'u').test(token))
                    ?.split('-')
                    .at(-1),
            );

        expect(blockOf(60) - 60 - SNACKBAR_GAP).toBe(widthOf('ring') + widthOf('ring-offset') + 8);
    });
});

describe('coveredByBar', () => {
    it('is true when the boxes intersect', () => {
        expect(coveredByBar(box({}), bar)).toBe(true);
    });

    it.each([
        ['above the bar', box({ top: 400, bottom: 440 })],
        ['touching its top edge', box({ top: 460, bottom: 500 })],
        ['below the bar', box({ top: 600, bottom: 640 })],
        ['beside it, level with it', box({ left: 400, right: 500 })],
        ['touching its side', box({ left: 366, right: 466 })],
    ])('is false for a box %s', (_name, rect) => {
        expect(coveredByBar(rect, bar)).toBe(false);
    });

    it('is false for an empty bar, which covers nothing', () => {
        expect(coveredByBar(box({}), { ...bar, bottom: bar.top })).toBe(false);
        expect(coveredByBar(box({}), { top: 500, bottom: 500, left: 0, right: 0 })).toBe(false);
    });
});
