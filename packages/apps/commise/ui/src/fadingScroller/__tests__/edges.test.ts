import { describe, expect, it } from 'vitest';

import { edgesOf, FADE, fadeLength, fadeLengthCss, type AreaSpan } from '../edges.js';

const AREAS: readonly AreaSpan[] = [
    { top: 0, bottom: 150, ground: 'readingGround' },
    { top: 150, bottom: 300, ground: 'paperRaised' },
];

const view = (offset: number, content = 300) => ({ offset, viewport: 100, content });

describe('edgesOf: what each edge of a scroller draws', () => {
    it('draws nothing while the content fits', () => {
        expect(edgesOf(view(0, 100), [{ top: 60, bottom: 130 }], AREAS)).toEqual({
            scrolls: false,
            top: null,
            bottom: null,
        });
    });

    it('draws only the bottom at rest and only the top at the end', () => {
        expect(edgesOf(view(0), [], AREAS)).toEqual({
            scrolls: true,
            top: null,
            bottom: { ground: 'readingGround', cover: 0 },
        });
        expect(edgesOf(view(200), [], AREAS)).toEqual({
            scrolls: true,
            top: { ground: 'paperRaised', cover: 0 },
            bottom: null,
        });
    });

    it('gives each edge the ground of the area under it', () => {
        const edges = edgesOf(view(100), [], AREAS);

        expect(edges.top?.ground).toBe('readingGround');
        expect(edges.bottom?.ground).toBe('paperRaised');
    });

    it('changes an edge’s ground when a scroll moves the border past it, and keeps the other', () => {
        expect(edgesOf(view(40), [], AREAS).bottom?.ground).toBe('readingGround');

        const moved = edgesOf(view(60), [], AREAS);

        expect(moved.bottom?.ground).toBe('paperRaised');
        expect(moved.top?.ground).toBe('readingGround');
    });

    it('takes the area on the viewport’s side of a border that lies on an edge', () => {
        expect(edgesOf(view(50), [], AREAS).bottom?.ground).toBe('readingGround');
        expect(edgesOf(view(150), [], AREAS).top?.ground).toBe('paperRaised');
    });

    it('carries the cover of the line that shows less than half', () => {
        const edges = edgesOf(view(50), [{ top: 30, bottom: 60 }], AREAS);

        expect(edges.top).toEqual({ ground: 'readingGround', cover: 10 });
    });

    it('draws nothing at an edge with no area under it, because it has no colour', () => {
        expect(edgesOf(view(100), [], []).top).toBeNull();
    });
});

describe('edgesOf: a control in an area', () => {
    const controlled: readonly AreaSpan[] = [...AREAS, { top: 80, bottom: 120, ground: null }];

    it('draws no fade and no cover at an edge that lies inside it (D189)', () => {
        expect(edgesOf(view(0), [{ top: 90, bottom: 110 }], controlled).bottom).toBeNull();
        expect(edgesOf(view(100), [], controlled).top).toBeNull();
    });

    it('draws as before at an edge outside it', () => {
        expect(edgesOf(view(0), [], controlled).top).toBeNull();
        expect(edgesOf(view(130), [], controlled).top).toEqual({ ground: 'readingGround', cover: 0 });
    });
});

describe('the fade length (spec sections 4 and 15), one source for web and native', () => {
    it('is 28px or 1.25rem, whichever is more, and 12px after a covered line', () => {
        expect(FADE).toEqual({ minPx: 28, rem: 1.25, afterCoverPx: 12 });
        expect(fadeLengthCss(0)).toBe('max(28px, 1.25rem)');
        expect(fadeLengthCss(1)).toBe('12px');
    });

    it('has the same rule in points, for the size a rem has on the device', () => {
        expect(fadeLength(0, 16)).toBe(28);
        expect(fadeLength(0, 32)).toBe(40);
        expect(fadeLength(1, 16)).toBe(12);
    });
});
