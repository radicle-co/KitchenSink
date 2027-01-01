'use client';

/**
 * @module @commise/ui/fading-scroller — the web vertical scroller: an edge fades while more content lies past it, and
 * no line shows less than half. Both are layers over the content, in the colour of the area under that edge.
 */
import type { FC } from 'react';

import { FOCUS_RING_CLASS } from '../focusRing/focusRingClass.js';
import { fadeLengthCss } from './edges.js';
import type { FadingScrollerProps } from './props.js';
import { ScrollerEdge } from './ScrollerEdge.js';
import { useLineRects } from './useLineRects.js';

/**
 * Follows the scroller and places its two edges.
 *
 * @pattern Template — a fading frame around the host's children
 *
 * @componentKind orchestration
 */
export const FadingScroller: FC<FadingScrollerProps> = ({ children, label }) => {
    const { setScroller, setContent, edges } = useLineRects();

    return (
        <div className="relative flex min-h-0 flex-1 flex-col">
            <div
                ref={setScroller}
                {...(edges.scrolls ? { role: 'region', 'aria-label': label, tabIndex: 0 } : {})}
                // The padding keeps a control the browser scrolls to clear of the fade, and at the foot clear of a snackbar
                // too. `relative`: text for screen readers only scrolls with the content.
                data-snackbar-region
                style={{
                    scrollPaddingTop: fadeLengthCss(0),
                    scrollPaddingBottom: `max(${fadeLengthCss(0)}, var(--snackbar-block, 0px))`,
                }}
                className="peer relative min-h-0 flex-1 overflow-y-auto focus-visible:outline-none"
            >
                <div ref={setContent} className="flex min-h-full flex-col">
                    {children}
                </div>
            </div>
            {edges.top === null ? null : <ScrollerEdge side="top" edge={edges.top} />}
            {edges.bottom === null ? null : <ScrollerEdge side="bottom" edge={edges.bottom} />}
            {/* The ring is the last layer: an edge's cover would hide one drawn on the scroller's own box. */}
            <div aria-hidden="true" className={`pointer-events-none absolute inset-0 ${FOCUS_RING_CLASS.peer}`} />
        </div>
    );
};
