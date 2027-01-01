import { describe, expect, it } from 'vitest';

import { hiddenSliver } from '../hiddenSliver.js';

/** A viewport 100 px high that shows the content from 200 to 300. Each line below is 100 px high. */
const VIEW = { top: 200, bottom: 300 };

/** A line of 100 px of which `shown` px lie inside the top edge. */
const atTop = (shown: number) => ({ top: 100 + shown, bottom: 200 + shown });

/** A line of 100 px of which `shown` px lie inside the bottom edge. */
const atBottom = (shown: number) => ({ top: 300 - shown, bottom: 400 - shown });

describe('hiddenSliver: a line that shows less than half is covered', () => {
    it.each([
        [49, 49],
        [50, 0],
        [51, 0],
    ])('covers %i shown px at the top with %i px', (shown, cover) => {
        expect(hiddenSliver(VIEW, [atTop(shown)])).toEqual({ top: cover, bottom: 0 });
    });

    it.each([
        [49, 49],
        [50, 0],
        [51, 0],
    ])('covers %i shown px at the bottom with %i px', (shown, cover) => {
        expect(hiddenSliver(VIEW, [atBottom(shown)])).toEqual({ top: 0, bottom: cover });
    });

    it('covers each edge by its own line', () => {
        expect(hiddenSliver(VIEW, [atTop(30), atBottom(20)])).toEqual({ top: 30, bottom: 20 });
    });

    it('covers the whole of the largest sliver at an edge', () => {
        expect(hiddenSliver(VIEW, [atBottom(10), atBottom(40)])).toEqual({ top: 0, bottom: 40 });
    });

    it('rounds a part of a pixel up, so that no hairline is left', () => {
        expect(hiddenSliver(VIEW, [atBottom(20.25)])).toEqual({ top: 0, bottom: 21 });
    });

    it('covers nothing for lines wholly inside or wholly outside', () => {
        const lines = [
            { top: 0, bottom: 100 },
            { top: 100, bottom: 200 },
            { top: 210, bottom: 290 },
            { top: 300, bottom: 400 },
        ];

        expect(hiddenSliver(VIEW, lines)).toEqual({ top: 0, bottom: 0 });
    });

    it('covers nothing when there are no lines', () => {
        expect(hiddenSliver(VIEW, [])).toEqual({ top: 0, bottom: 0 });
    });

    it('covers again at the top when a cover cuts a neighbour beside it to less than half', () => {
        // The view starts at 90. 70..100 shows 10 of 30: covered. Then 80..108, beside it, shows 8 of 28: covered too.
        const lines = [
            { top: 80, bottom: 108 },
            { top: 70, bottom: 100 },
        ];

        expect(hiddenSliver({ top: 90, bottom: 500 }, lines).top).toBe(18);
    });

    it('does the same at the bottom', () => {
        const lines = [
            { top: 182, bottom: 210 },
            { top: 190, bottom: 220 },
        ];

        expect(hiddenSliver({ top: 0, bottom: 200 }, lines).bottom).toBe(18);
    });
});

describe('hiddenSliver: a neighbour that starts inside the edge, and is cut by the cover', () => {
    it('covers it at the top', () => {
        // 70..100 shows 10 of 30 px: covered. 92..102 starts inside the edge and then shows nothing whole: covered too.
        const lines = [
            { top: 70, bottom: 100 },
            { top: 92, bottom: 102 },
        ];

        expect(hiddenSliver({ top: 90, bottom: 500 }, lines).top).toBe(12);
    });

    it('covers it at the bottom', () => {
        const lines = [
            { top: 190, bottom: 220 },
            { top: 188, bottom: 198 },
        ];

        expect(hiddenSliver({ top: 0, bottom: 200 }, lines).bottom).toBe(12);
    });
});
