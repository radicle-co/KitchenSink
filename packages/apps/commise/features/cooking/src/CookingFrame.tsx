'use client';

/**
 * @module CookingFrame — the web cooking surface: full screen, outside AppShell, because cooking is a
 * focused task.
 *
 * One centred column at every band: the top bar pinned at the top, the foot pinned at the bottom (the
 * Next preview above the actions), and only the body between them scrolls, so a focus line taller than the screen at
 * the largest text never pushes the place or Back / Next away. The foot keeps a gap above it, so a line cut off at the
 * bottom of the body reads as more to scroll. The surface is a size container, for the under-360 width rules and the
 * short-screen height rule, and is busy while the recipe loads.
 *
 * Given a `column`, the frame wraps it in a probe the snackbar host reads the layout from, and sets it beside the whole
 * stack (notice, top bar, body and foot) in `CookingTwoColumnLayout`, and the stack keeps its own 680 cap there.
 * Without one it is the one centred column above.
 *
 * The route's offline notice (`CookingNoticeSlot`) is the first thing in the centred column, above the top bar and
 * starting where it starts.
 *
 * Props → JSX, plus the notice slot it reads from context.
 */
import type { FC } from 'react';

import type { CookingFrameProps } from './cookingViewProps.js';
import { COOKING_FOOT_ID, useFootRef } from './CookingFootInsets.js';
import { COOKING_COLUMN } from './cookingLayout.js';
import { useSlotRef } from './useSlotRef.js';
import { useCookingNotice } from './CookingNoticeSlot.js';
import { CookingTwoColumnLayout } from './CookingTwoColumnLayout.js';

/** The id of the cooking surface's `main`. */
const COOKING_SURFACE_ID = 'cooking-surface';

/**
 * The web cooking surface.
 *
 * @componentKind render
 */
export const CookingFrame: FC<CookingFrameProps> = ({ topBar, body, foot, busy, column, children }) => {
    const notice = useCookingNotice();
    const footRef = useFootRef();
    const slotRef = useSlotRef();
    const stack = (
        <div className={`mx-auto flex min-h-0 w-full flex-1 flex-col ${COOKING_COLUMN.webClassName}`}>
            {notice}
            {topBar}
            {/* The room for the snackbar is this region's own. `relative` clips its visually hidden text with it: that
                text otherwise makes the document scroll, and a reveal then moves the whole page. */}
            <div data-cooking-scroll data-snackbar-region className="relative min-h-0 flex-1 overflow-y-auto">
                {body}
            </div>
            {foot === undefined ? null : (
                <div ref={footRef} id={COOKING_FOOT_ID} data-cooking-foot className="flex flex-col gap-2 pt-3">
                    {children}
                    {foot.preview}
                    {foot.actions}
                </div>
            )}
        </div>
    );

    return (
        <main
            id={COOKING_SURFACE_ID}
            aria-busy={busy ? true : undefined}
            className="flex h-dvh flex-col bg-canvas text-ink [container-type:size]"
        >
            {column === undefined ? (
                stack
            ) : (
                <CookingTwoColumnLayout column={<div ref={slotRef}>{column}</div>}>{stack}</CookingTwoColumnLayout>
            )}
        </main>
    );
};
