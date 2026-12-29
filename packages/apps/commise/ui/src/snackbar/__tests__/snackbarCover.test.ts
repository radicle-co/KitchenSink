/**
 * The snackbar cover rules (plan 0014 U1, #642): the padding the bar occupies and whether it covers a box.
 *
 * Mutation lens: drop the empty-bar case, test y only, or count touching edges, and a test below fails.
 */
import { describe, expect, it } from 'vitest';

import { FOCUS_RING_CLASS } from '../../focusRing/focusRingClass.js';
import {
    blockOf,
    coverOf,
    coveredByBar,
    needsClearance,
    nextSnackbarRoom,
    type CoverRect,
    type SnackbarRoomInput,
} from '../snackbarCover.js';
import { SNACKBAR_GAP } from '../props.js';

const bar: CoverRect = { top: 500, bottom: 560, left: 16, right: 366 };
const box = (edges: Partial<CoverRect>): CoverRect => ({ top: 480, bottom: 520, left: 20, right: 120, ...edges });

describe('coverOf', () => {
    it('is nothing with no bar', () => {
        expect(coverOf(800, null)).toBe(0);
    });

    it('is the scroller below the bar, and the focus ring with the 8 px house gap above it', () => {
        expect(coverOf(600, bar)).toBe(112);
    });

    it('is never negative: a scroller that ends above the clearance has nothing covered', () => {
        expect(coverOf(488, bar)).toBe(0);
        expect(coverOf(300, bar)).toBe(0);
    });

    it('is nothing for an empty bar', () => {
        expect(coverOf(800, { ...bar, bottom: bar.top })).toBe(0);
    });
});

describe('blockOf', () => {
    it('is nothing for an empty region', () => {
        expect(blockOf(0)).toBe(0);
    });

    it('is the bar, the gap under it, and the focus ring with the 8 px house gap above it', () => {
        // 60 px of bar, the 16 px gap and the 12 px clearance.
        expect(blockOf(60)).toBe(88);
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
        ['touching its bottom edge', box({ top: 560, bottom: 600 })],
        ['touching its right side', box({ left: 366, right: 466 })],
        ['touching its left side', box({ left: 0, right: 16 })],
    ])('is false for a box %s', (_name, rect) => {
        expect(coveredByBar(rect, bar)).toBe(false);
    });

    it('is false for an empty bar, which covers nothing', () => {
        expect(coveredByBar(box({}), { ...bar, bottom: bar.top })).toBe(false);
        expect(coveredByBar(box({}), { ...bar, left: 60, right: 60 })).toBe(false);
    });
});

describe('needsClearance', () => {
    it('is true for a box 5 px above the bar, which does not cover it', () => {
        const near = box({ top: 455, bottom: 495 });

        expect(coveredByBar(near, bar)).toBe(false);
        expect(needsClearance(near, bar)).toBe(true);
    });

    it('is false for a box exactly the clearance above the bar', () => {
        expect(needsClearance(box({ top: 448, bottom: 488 }), bar)).toBe(false);
    });

    it('is false beside the bar', () => {
        expect(needsClearance(box({ top: 455, bottom: 495, left: 400, right: 500 }), bar)).toBe(false);
    });

    it('is false for an empty bar', () => {
        expect(needsClearance(box({ top: 455, bottom: 495 }), { ...bar, bottom: bar.top })).toBe(false);
    });
});

/** A short page (content 400 in a viewport of 800) with no room held and nothing covered. */
const scroller = (over: Partial<SnackbarRoomInput> = {}): SnackbarRoomInput => ({
    held: 0,
    block: 88,
    offset: 0,
    viewport: 800,
    contentHeight: 400,
    controlCovered: false,
    contentCovered: false,
    ...over,
});

/** A page of `content` px holding 88 px of room, scrolled to `offset`; `contentHeight` includes the room. */
const holding = (content: number, offset: number, over: Partial<SnackbarRoomInput> = {}): SnackbarRoomInput =>
    scroller({ held: 88, block: 0, contentHeight: content + 88, offset, ...over });

describe('nextSnackbarRoom: room on demand', () => {
    it('gives a short page that the bar covers nothing of no room', () => {
        expect(nextSnackbarRoom(scroller())).toBe(0);
    });

    it('gives a page that already overflows the block', () => {
        expect(nextSnackbarRoom(scroller({ contentHeight: 801 }))).toBe(88);
    });

    it('does not count content that exactly fills the viewport as overflow', () => {
        expect(nextSnackbarRoom(scroller({ contentHeight: 800 }))).toBe(0);
    });

    it('gives a short page with a covered control the block', () => {
        expect(nextSnackbarRoom(scroller({ controlCovered: true }))).toBe(88);
    });

    it('gives a short page with covered content the block, whatever holds focus', () => {
        expect(nextSnackbarRoom(scroller({ contentCovered: true }))).toBe(88);
    });

    it('does not let the held room itself count as overflow', () => {
        expect(nextSnackbarRoom(holding(750, 0, { block: 88 }))).toBe(50);
    });
});

describe('nextSnackbarRoom: release without a jump', () => {
    it('lets all the room go once it is scrolled off screen', () => {
        expect(nextSnackbarRoom(holding(2000, 0))).toBe(0);
    });

    it('keeps exactly the part of the room still on screen', () => {
        // Viewport foot at 1200 + 800 = 2000 + 30: 30 px of the room shows.
        expect(nextSnackbarRoom(holding(2000, 1230))).toBe(30);
    });

    it('keeps all of a room that is fully on screen, and no more on a bounce past the end', () => {
        expect(nextSnackbarRoom(holding(400, 0))).toBe(88);
        expect(nextSnackbarRoom(holding(2000, 1400))).toBe(88);
    });

    it('takes a taller replacement bar while the page still asks for room', () => {
        expect(nextSnackbarRoom(holding(2000, 0, { block: 120 }))).toBe(120);
    });

    it.each([0, 500, 1200, 1230, 1288])('never clamps the offset (%i)', (offset) => {
        const room = nextSnackbarRoom(holding(2000, offset));

        expect(2000 + room - 800).toBeGreaterThanOrEqual(Math.min(offset, 2000 + 88 - 800));
    });
});
