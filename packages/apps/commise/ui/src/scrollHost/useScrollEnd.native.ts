/**
 * @module @commise/ui/scroll-host — one native scroller's end (plan 0014, #642): the field reveal host over it, and the
 * room it adds for the showing snackbar (`nextSnackbarRoom`).
 *
 * ⚠️ It holds two refs, sanctioned in `patternRegister.test.ts`'s `REF_MODULES`: the scroller as last measured, and how
 * many ends it has. Neither is read in render.
 *
 * @pattern Facade — one hook over the field reveal host and the room Specification
 */
import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { FieldRevealContext, type FieldRevealer, type RevealRequest } from '../fieldReveal/fieldRevealContext.js';
import { measureCover, measureScrollerFrame, revealScrollerOf } from '../fieldReveal/measureField.native.js';
import { useFieldRevealHost } from '../fieldReveal/useFieldRevealHost.native.js';
import { SnackbarBarContext } from '../snackbar/snackbarBarContext.js';
import { coveredByBar, nextSnackbarRoom } from '../snackbar/snackbarCover.js';
import type { LayoutReport, ScrollReport, ScrollTarget } from './props.js';
import type { ScrollCover } from './scrollCoverContext.js';

/** The scroller as last measured: read when an event arrives, never in render. */
interface Geometry {
    offset: number;
    viewport: number;
    /** The content's height less the room it was laid out with. */
    natural: number;
    /** The room in the committed render. */
    room: number;
    top: number;
    cover: number;
}

/** What the `ScrollHost` wires. */
export interface ScrollEndHost {
    /** For `ScrollCoverContext`. */
    readonly end: ScrollCover;
    /** For `FieldRevealContext`: the host's own once the scroller has an end, else the one above. Stable. */
    readonly revealer: FieldRevealer;
    readonly onLayout: (event: LayoutReport) => void;
    readonly onContentSizeChange: (width: number, height: number) => void;
    readonly onScroll: (event: ScrollReport) => void;
    readonly onScrollSettled: () => void;
    readonly onDragEnd: () => void;
    readonly onMomentumBegin: () => void;
    /** The cook scrolled the page. */
    readonly onCookScroll: () => void;
    /** A different scroller attached: it starts at the top. Stable. */
    readonly reset: () => void;
}

/**
 * The end of one scroller.
 *
 * @param scroller - The host's scroller, `null` before it mounts.
 * @returns The handlers for the scroller and what its end draws.
 * @sideEffect Measures the scroller and its fields, and scrolls it.
 */
export function useScrollEnd(scroller: ScrollTarget | null): ScrollEndHost {
    const reveal = useFieldRevealHost({ current: revealScrollerOf(scroller) });
    const above = useContext(FieldRevealContext);
    const bar = useContext(SnackbarBarContext);
    const [room, setRoom] = useState(0);
    const geometry = useRef<Geometry>({ offset: 0, viewport: 0, natural: 0, room: 0, top: 0, cover: 0 });
    const { needsRoom, revealer: own, onScrollSettled, endScroll } = reveal;

    const evaluate = useCallback((): void => {
        const { top, natural, offset, viewport, cover, room: drawn } = geometry.current;

        // With no bar and no room there is nothing to work out, and nothing to draw again.
        if (bar === null && drawn === 0) {
            return;
        }

        const contentBottom = top + natural - offset;

        setRoom((held) =>
            nextSnackbarRoom({
                held,
                block: cover,
                offset,
                viewport,
                contentHeight: natural + held,
                // Room that was given stays while the bar shows, or the page it lets scroll springs back.
                controlCovered: needsRoom || (bar !== null && held > 0),
                contentCovered:
                    bar !== null && coveredByBar({ top, bottom: contentBottom, left: bar.left, right: bar.right }, bar),
            }),
        );
    }, [bar, needsRoom]);

    // A native size report can follow the commit at once, so the drawn room is recorded with it.
    useLayoutEffect(() => {
        geometry.current.room = room;
    }, [room]);

    // The frame and the cover are read again when the bar's box, or the scroller's own layout, changes.
    const [layouts, setLayouts] = useState(0);
    useEffect(() => {
        const view = revealScrollerOf(scroller);
        let released = false;

        const measured: Promise<Partial<Geometry>> =
            bar === null || view === null
                ? Promise.resolve({ cover: 0 })
                : Promise.all([measureScrollerFrame(view), measureCover(view, bar)]).then(([frame, cover]) => ({
                      top: frame?.top ?? 0,
                      cover,
                  }));

        void measured.then((patch) => {
            if (!released) {
                Object.assign(geometry.current, patch);
                evaluate();
            }

            return undefined;
        });

        return () => {
            released = true;
        };
    }, [bar, scroller, layouts, evaluate]);

    const ends = useRef(0);
    const join = useCallback((): (() => void) => {
        ends.current += 1;

        return () => {
            ends.current -= 1;
        };
    }, []);
    const revealer = useCallback<FieldRevealer>(
        (request: RevealRequest) => (ends.current > 0 ? own : above)(request),
        [own, above],
    );
    const reset = useCallback(() => {
        geometry.current.offset = 0;
        endScroll();
    }, [endScroll]);

    return {
        end: { room, spacer: reveal.spacer, join },
        revealer,
        onLayout: (event) => {
            geometry.current.viewport = event.nativeEvent.layout.height;
            reveal.onViewportLayout(event);
            setLayouts((count) => count + 1);
        },
        onContentSizeChange: (width, height) => {
            geometry.current.natural = height - geometry.current.room;
            reveal.onContentSizeChange(width, height);
            evaluate();
        },
        onScroll: (event) => {
            geometry.current.offset = event.nativeEvent.contentOffset.y;
            evaluate();
        },
        onScrollSettled,
        onDragEnd: reveal.onDragEnd,
        onMomentumBegin: reveal.onMomentumBegin,
        onCookScroll: reveal.onCookScroll,
        reset,
    };
}
