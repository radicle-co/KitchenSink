'use client';

/**
 * @module @commise/ui/fading-scroller — the web scroller's reading of its own lines. The browser keeps line boxes to
 * itself; a `Range` over each text node is the one door to them. The lines are read when the content or a size changes,
 * and a scroll only does the sum.
 *
 * @pattern Adapter over the DOM's line rects, scroll position and ResizeObserver
 * @sideEffect Subscribes to the scroller's `scroll` event, to the size of the scroller and its content, and to changes
 *     of the content's nodes while mounted.
 */
import { useEffect, useState } from 'react';

import { edgesOf, NO_EDGES, sameEdges, type AreaSpan, type Edges } from './edges.js';
import type { LineSpan } from './hiddenSliver.js';
import type { ScrollerGround } from './props.js';

/** What the leaf needs to draw its edges. */
export interface LineRects {
    readonly setScroller: (element: HTMLElement | null) => void;
    readonly setContent: (element: HTMLElement | null) => void;
    readonly edges: Edges;
}

/**
 * Join the boxes of one line: text of two styles gives one box for each. Glyph boxes of two lines can overlap by a few
 * px, so only a box that shares more than half of the smaller height joins.
 */
function mergedLines(boxes: readonly LineSpan[]): LineSpan[] {
    const lines: LineSpan[] = [];

    for (const box of [...boxes].sort((a, b) => a.top - b.top)) {
        const last = lines.at(-1);

        if (
            last !== undefined &&
            Math.min(last.bottom, box.bottom) - box.top > Math.min(last.bottom - last.top, box.bottom - box.top) / 2
        ) {
            lines[lines.length - 1] = { top: last.top, bottom: Math.max(last.bottom, box.bottom) };
        } else {
            lines.push({ top: box.top, bottom: box.bottom });
        }
    }

    return lines;
}

/** The top of the content, in the viewport's coordinates. */
function originOf(scroller: HTMLElement): number {
    return scroller.getBoundingClientRect().top - scroller.scrollTop;
}

/** Every line of text under `content`, in the content coordinates of `scroller`. */
function linesOf(scroller: HTMLElement, content: HTMLElement): LineSpan[] {
    const origin = originOf(scroller);
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const boxes: LineSpan[] = [];

    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        range.selectNodeContents(node);

        for (const rect of range.getClientRects()) {
            if (rect.height > 0) {
                boxes.push({ top: rect.top - origin, bottom: rect.bottom - origin });
            }
        }
    }

    return mergedLines(boxes);
}

/** Every `ScrollerArea` under `content`, in the same coordinates. */
function areasOf(scroller: HTMLElement, content: HTMLElement): AreaSpan[] {
    const origin = originOf(scroller);

    return [...content.querySelectorAll<HTMLElement>('[data-ground]')].map((area) => {
        const rect = area.getBoundingClientRect();

        const ground = area.dataset['ground'] as ScrollerGround; // `ScrollerArea` alone writes it, from that type.

        return { top: rect.top - origin, bottom: rect.bottom - origin, ground };
    });
}

/**
 * Follow one vertical scroller.
 *
 * @returns The refs for the scroller and its content, and what each edge draws.
 */
export function useLineRects(): LineRects {
    const [scroller, setScroller] = useState<HTMLElement | null>(null);
    const [content, setContent] = useState<HTMLElement | null>(null);
    const [edges, setEdges] = useState<Edges>(NO_EDGES);

    useEffect(() => {
        if (scroller === null || content === null) {
            return undefined;
        }

        let lines: readonly LineSpan[] = [];
        let areas: readonly AreaSpan[] = [];

        const place = (): void => {
            const { scrollTop, clientHeight, scrollHeight } = scroller;
            const next = edgesOf({ offset: scrollTop, viewport: clientHeight, content: scrollHeight }, lines, areas);

            setEdges((current) => (sameEdges(current, next) ? current : next));
        };

        const measure = (): void => {
            lines = linesOf(scroller, content);
            areas = areasOf(scroller, content);
            place();
        };

        measure();
        scroller.addEventListener('scroll', place, { passive: true });

        const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
        const mutation = new MutationObserver(measure);

        resize?.observe(scroller);
        resize?.observe(content);
        mutation.observe(content, {
            attributeFilter: ['data-ground'],
            childList: true,
            characterData: true,
            subtree: true,
        });

        return () => {
            scroller.removeEventListener('scroll', place);
            resize?.disconnect();
            mutation.disconnect();
        };
    }, [scroller, content]);

    return { setScroller, setContent, edges };
}
