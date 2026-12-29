/**
 * @module @commise/ui/scroll-host — one native scroller's end (plan 0014, #642): the field reveal host over it, and the
 * room it adds for the showing snackbar (`nextSnackbarRoom`).
 *
 * @pattern Facade — one hook over the field reveal host and the room Specification
 */
import { useCallback, useContext, useEffect, useLayoutEffect, useState } from 'react';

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

/** The geometry, changed only through `update`. */
function makeGeometryStore(): { read: () => Readonly<Geometry>; update: (patch: Partial<Geometry>) => void } {
    let geometry: Geometry = { offset: 0, viewport: 0, natural: 0, room: 0, top: 0, cover: 0 };

    return {
        read: () => geometry,
        update: (patch) => {
            geometry = { ...geometry, ...patch };
        },
    };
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
    /** The cook scrolled the page. */
    readonly onCookScroll: () => void;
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
    const [store] = useState(makeGeometryStore);
    const { needsRoom, revealer: own, onScrollSettled } = reveal;

    const evaluate = useCallback((): void => {
        const geometry = store.read();
        const contentBottom = geometry.top + geometry.natural - geometry.offset;

        setRoom((held) =>
            nextSnackbarRoom({
                held,
                block: geometry.cover,
                offset: geometry.offset,
                viewport: geometry.viewport,
                contentHeight: geometry.natural + held,
                controlCovered: needsRoom,
                contentCovered:
                    bar !== null &&
                    coveredByBar({ top: geometry.top, bottom: contentBottom, left: bar.left, right: bar.right }, bar),
            }),
        );
    }, [bar, store, needsRoom]);

    // A native size report can follow the commit at once, so the drawn room is recorded with it.
    useLayoutEffect(() => {
        store.update({ room });
    }, [store, room]);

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
                store.update(patch);
                evaluate();
            }
        });

        return () => {
            released = true;
        };
    }, [bar, scroller, layouts, store, evaluate]);

    const [join] = useState(() => {
        let ends = 0;

        return {
            enter: (): (() => void) => {
                ends += 1;

                return () => {
                    ends -= 1;
                };
            },
            has: (): boolean => ends > 0,
        };
    });
    const [revealer] = useState<FieldRevealer>(() => (request: RevealRequest) => (join.has() ? own : above)(request));

    return {
        end: { room, spacer: reveal.spacer, join: join.enter },
        revealer,
        onLayout: (event) => {
            store.update({ viewport: event.nativeEvent.layout.height });
            reveal.onViewportLayout(event);
            setLayouts((count) => count + 1);
        },
        onContentSizeChange: (width, height) => {
            store.update({ natural: height - store.read().room });
            reveal.onContentSizeChange(width, height);
            evaluate();
        },
        onScroll: (event) => {
            store.update({ offset: event.nativeEvent.contentOffset.y });
            evaluate();
        },
        onScrollSettled,
        onCookScroll: reveal.onCookScroll,
    };
}
