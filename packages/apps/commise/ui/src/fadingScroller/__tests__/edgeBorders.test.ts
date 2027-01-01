/** Which area colours an edge at a border between two, and when two answers draw the same. */
import { describe, expect, it } from 'vitest';

import { edgesOf, sameEdges, type AreaSpan } from '../edges.js';

/** The other colour where a row needs two. */
const FIRST = 'readingGround';

const view = (offset: number, content = 300) => ({ offset, viewport: 100, content });

describe('edgesOf: borders between areas', () => {
    it('takes the area the edge lies in, by the half px', () => {
        const areas: readonly AreaSpan[] = [
            { top: 0, bottom: 100.5, ground: FIRST },
            { top: 100.5, bottom: 400, ground: 'paperRaised' },
        ];

        expect(edgesOf(view(100, 400), [], areas).top?.ground).toBe('paperRaised');
    });

    it('takes it whatever the order the areas report in', () => {
        const areas: readonly AreaSpan[] = [
            { top: 150, bottom: 300, ground: 'paperRaised' },
            { top: 0, bottom: 150, ground: FIRST },
        ];

        expect(edgesOf(view(100), [], areas).top?.ground).toBe(FIRST);
    });
});

describe('sameEdges: whether two answers draw the same', () => {
    const edges = { scrolls: true, top: { ground: 'paperRaised', cover: 0 }, bottom: null } as const;

    it('is true for equal answers', () => {
        expect(sameEdges(edges, { ...edges })).toBe(true);
    });

    it('is false when only a ground differs', () => {
        expect(sameEdges(edges, { ...edges, top: { ground: FIRST, cover: 0 } })).toBe(false);
    });

    it('is false when only a cover differs', () => {
        expect(sameEdges(edges, { ...edges, top: { ground: 'paperRaised', cover: 1 } })).toBe(false);
    });
});
