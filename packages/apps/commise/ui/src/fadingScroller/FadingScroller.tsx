'use client';

/**
 * @module @commise/ui/fading-scroller — the web vertical scroller: an edge fades while more content lies past it, and
 * no line shows less than half. Both are layers over the content, in the colour of the area under that edge.
 */
import type { FC } from 'react';

import { FOCUS_RING_CLASS } from '../focusRing/focusRingClass.js';
import type { FadingScrollerProps } from './props.js';
import { ScrollerEdge } from './ScrollerEdge.js';
import { useLineRects } from './useLineRects.js';

/**
 * Orchestration: follows the scroller and places its two edges.
 *
 * @pattern Template — a fading frame around the host's children
 *
 * @componentKind orchestration
 */
export const FadingScroller: FC<FadingScrollerProps> = ({ children, label }) => {
    const { setScroller, setContent, edges } = useLineRects();

    return (
        // The ring is on this box: the edge layers would cover a ring drawn on the scroller itself.
        <div className={`relative flex min-h-0 flex-1 flex-col ${FOCUS_RING_CLASS.within}`}>
            <div
                ref={setScroller}
                {...(edges.scrolls ? { role: 'region', 'aria-label': label, tabIndex: 0 } : {})}
                className="min-h-0 flex-1 overflow-y-auto focus-visible:outline-none"
            >
                <div ref={setContent}>{children}</div>
            </div>
            {edges.top === null ? null : <ScrollerEdge side="top" edge={edges.top} />}
            {edges.bottom === null ? null : <ScrollerEdge side="bottom" edge={edges.bottom} />}
        </div>
    );
};
