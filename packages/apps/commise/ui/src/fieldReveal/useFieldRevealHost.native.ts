/**
 * @module @commise/ui/field-reveal — the scroller host's side of the field reveal
 * (`docs/design/rowEditorOpenDecisions.md` E1, item 7 condition 2).
 *
 * A field's request arms the host. While armed, the host measures the field when the request arrives and again each
 * time the visible area changes size (on R7's path the keyboard rises after the request), and never on a change of the
 * content's size, so later list frames move nothing (P2). When the field and the room it needs do not fit, the host
 * lays out the space (`RevealSpacer`) as its scroller's last child; once the content is long enough, it scrolls the
 * field to the top of the visible area, once, animated unless reduce motion is on (or not yet known). The space then
 * follows the rows that arrive above it, so nothing jumps. The list closes, and the space goes.
 *
 * The visible area is the scroller's own `onLayout` height. With the keyboard avoider's `padding`, the scroller ends at
 * the pinned bar or the keyboard's top, so no keyboard metric is read and the keyboard is never counted twice.
 *
 * An ARRIVAL (`kind: 'arrival'`, `docs/design/uiOverhaul/ingredientArrival.md`) is the other request: a row has just
 * arrived straight above the field, and the host shows the row and the field together by the smallest scroll
 * (`spanTarget`). It needs no blank space, so it never lays any out and never touches the list's opening. It is checked
 * when it arrives and on each change of the visible area's size, and it scrolls at most once: the check that scrolls
 * disarms it, and a release (the key went, the cook typed, the field unmounted) cancels a check still measuring.
 *
 * A FOCUS (`kind: 'focus'`, `docs/design/uiOverhaul/specSharedSystem.md` §16.3) is a field the cook is typing in. The
 * host holds it until the field blurs and keeps it inside the visible area by the same smallest scroll, with no blank
 * space. It re-checks each time the visible area gets SHORTER (the keyboard rising, then the pinned footer) and never
 * on a taller area or a change of the content, so the cook's own scrolling is not undone. One exception: an `end` the
 * host could not read (the sheet's footer while it is pinned) is read again on the next growth of the area, once,
 * because the footer unpins after the last shrink; a focus whose end was read, or that has none, never re-checks on a
 * growth. A focus may carry an `end` (an open row editor's Done and Cancel): when the span from the field's top to the end's bottom fits, that span is
 * shown, so the actions land one gap above the keyboard; otherwise the field alone is, and the field wins. An arrival pending on the
 * same host wins (a focus is dropped while one waits, and an arrival replaces a held focus), and a list that is open
 * shows its own rows, so the focus waits for it to close.
 *
 * A TARGET (`kind: 'target'`) is a field a refused Publish named: the host centres it in the visible area (`centreTarget`),
 * once, and then calls `onShown`, where the field moves the screen-reader cursor to itself. `onShown` runs whether or
 * not anything moved and whether or not the field could be measured. A target waits for the visible area to be laid
 * out, replaces an older target, and clears a held focus, so the focus check cannot undo the centring.
 *
 * It holds no ref of its own: it reads the host's scroller ref inside effects and event handlers, never in render.
 *
 * @pattern Facade — one headless hook over the `fitsBelow` Specification, the `revealReducer` State and the
 *     `measureField` Adapter
 */
import { useEffect, useEffectEvent, useReducer, useState, type RefObject } from 'react';
import type { LayoutChangeEvent } from 'react-native';

import { useReduceMotion } from '../motion/useReduceMotion.native.js';
import { TARGET_GAP_DP, centreTarget } from './centreReveal.js';
import {
    REVEAL_CLOSED,
    REVEAL_GAP_DP,
    fitsBelow,
    revealReducer,
    revealTarget,
    spacerHasRoom,
    spacerHeight,
} from './fieldReveal.js';
import type { FieldRevealer, ListRequest, RevealRequest } from './fieldRevealContext.js';
import { measureField, scrollContentTo, type RevealScroller } from './measureField.native.js';
import type { RevealSpacerProps } from './RevealSpacer.native.js';
import { focusSpanBottom, spanTarget, startSpanTarget } from './spanReveal.js';

/**
 * The scroller's visible area and what the focus check keeps about it: how many times it got shorter and taller, and the
 * one-shot re-read of an `end` the host could not read (the sheet's footer while it is pinned).
 */
interface VisibleArea {
    readonly height: number;
    readonly shrinks: number;
    readonly grows: number;
    /** The growth count a check left an unread end at; the next growth then asks for one re-check. `null`: nothing waits. */
    readonly armedAt: number | null;
    /** The focus that armed the re-check; the re-check belongs to it and ends with it. */
    readonly armedFor: FocusRequest | null;
    /** The focus the latest re-check is for. */
    readonly recheckFor: FocusRequest | null;
    /** How many re-checks were asked for; the focus check runs again on each. */
    readonly rechecks: number;
}

const NO_AREA: VisibleArea = {
    height: 0,
    shrinks: 0,
    grows: 0,
    armedAt: null,
    armedFor: null,
    recheckFor: null,
    rechecks: 0,
};

/**
 * The area after the scroller laid out at `height`. A growth with an unread end waiting asks for the one re-check.
 *
 * @returns The same object when the height is unchanged. Pure.
 */
function areaResized(previous: VisibleArea, height: number): VisibleArea {
    if (previous.height === height) {
        return previous;
    }

    const grew = previous.height > 0 && height > previous.height;
    const next = {
        ...previous,
        height,
        shrinks: previous.shrinks + (previous.height > 0 && height < previous.height ? 1 : 0),
        grows: previous.grows + (grew ? 1 : 0),
    };

    return grew && previous.armedAt !== null
        ? { ...next, armedAt: null, recheckFor: previous.armedFor, rechecks: previous.rechecks + 1 }
        : next;
}

/**
 * The area after an ordinary focus check answered. A check that could not read its end arms the re-check, or asks for it
 * at once when the area grew while the check was in flight; a check that read it, or has none, disarms. The re-check itself
 * never calls this, so it runs once.
 *
 * @param previous - The area.
 * @param grewBefore - The growth count when the check started.
 * @param endUnread - Whether the check named an end it could not read.
 * @param request - The focus the check was for.
 * @returns The same object when nothing changes. Pure.
 */
function armUnreadEnd(
    previous: VisibleArea,
    grewBefore: number,
    endUnread: boolean,
    request: FocusRequest,
): VisibleArea {
    if (!endUnread) {
        return previous.armedAt === null ? previous : { ...previous, armedAt: null };
    }

    return previous.grows > grewBefore
        ? { ...previous, armedAt: null, recheckFor: request, rechecks: previous.rechecks + 1 }
        : { ...previous, armedAt: grewBefore, armedFor: request };
}

/** What the host renders with. */
export interface FieldRevealHost {
    /** For `FieldRevealContext`. Its identity never changes. */
    readonly revealer: FieldRevealer;
    /** For the scroller's `onLayout`: the visible area. */
    readonly onViewportLayout: (event: LayoutChangeEvent) => void;
    /** For the `RevealSpacer` after the scroller's other children; `null` while no reveal needs it. */
    readonly spacer: RevealSpacerProps | null;
}

/** A request to show an element once: its start, or only if it is hidden. */
type StartRequest = Extract<RevealRequest, { readonly kind: 'start' | 'nearest' }>;

/** A focus the host holds. */
type FocusRequest = Extract<RevealRequest, { readonly kind: 'focus' }>;

/** The two requests the host holds in one slot: an arrival waits for a scroll, a focus waits for a blur. */
type PendingRequest = Extract<RevealRequest, { readonly kind: 'arrival' | 'focus' }>;

/**
 * Host field reveals for one scroller.
 *
 * @param scroller - The host's ref to its `ScrollView`.
 * @returns The revealer, the scroller's layout handler and the space's props.
 * @sideEffect Measures a requesting field against the scroller, and scrolls it.
 */
export function useFieldRevealHost(scroller: RefObject<RevealScroller | null>): FieldRevealHost {
    const [state, dispatch] = useReducer(revealReducer, REVEAL_CLOSED);
    // The visible area, and how many times it has got SHORTER: a held focus re-checks on each of those and on nothing
    // else, and counting them in state spares a ref to remember the last height.
    const [area, setArea] = useState(NO_AREA);
    const viewport = area.height;
    const reduceMotion = useReduceMotion();
    // The request now waiting: an arrival waits for a check that scrolls, a focus for its field to blur. Apart from the
    // list's opening, which it never shares a state with.
    const [pending, setPending] = useState<PendingRequest | null>(null);
    // The target waiting to be shown; one-shot.
    const [target, setTarget] = useState<Extract<RevealRequest, { readonly kind: 'target' }> | null>(null);
    // The element a deep link named, waiting to be put at the top; one-shot.
    const [start, setStart] = useState<StartRequest | null>(null);
    const [revealer] = useState(() => {
        // The element the cook was taken to is the one to show, so nothing held earlier may move it again.
        const holdStart = (request: StartRequest): (() => void) => {
            setPending(null);
            setStart(request);

            return () => {
                setStart((current) => (current === request ? null : current));
            };
        };

        const reveal: FieldRevealer = (request) => {
            switch (request.kind) {
                case 'arrival':
                    // An arrival replaces a focus the host held.
                    setPending(request);

                    return () => {
                        setPending((current) => (current === request ? null : current));
                    };

                case 'focus':
                    // A focus is dropped while an arrival is pending: the arrival shows the field with its row.
                    setPending((current) => (current?.kind === 'arrival' ? current : request));

                    return () => {
                        setPending((current) => (current === request ? null : current));
                    };

                case 'target':
                    // The field the cook was taken to is the field to show, so nothing held earlier may move it again.
                    setPending(null);
                    setTarget(request);

                    return () => {
                        setTarget((current) => (current === request ? null : current));
                    };

                case 'start':
                    return holdStart(request);

                case 'nearest':
                    return holdStart(request);

                case 'list':
                    dispatch({ kind: 'requested', request });

                    return () => {
                        dispatch({ kind: 'released', field: request.field });
                    };
            }
        };

        return reveal;
    });
    // Reads the visible area as it is when the check runs; only the request and a change of size run one.
    const check = useEffectEvent((request: ListRequest): void => {
        const view = scroller.current;

        if (view === null) {
            return;
        }

        void measureField(request.field, view).then((measure) => {
            if (measure !== null && !fitsBelow(measure, request.below, viewport)) {
                dispatch({ kind: 'misfit', field: request.field, target: revealTarget(measure) });
            }
        });
    });
    const armed = state.kind === 'armed' ? state.request : null;

    useEffect(() => {
        if (armed !== null && viewport > 0) {
            check(armed);
        }
    }, [armed, viewport]);

    // Reads the reduce-motion answer as it is when the scroll runs; a change of it re-checks nothing.
    const scrollTo = useEffectEvent((view: RevealScroller, y: number): void => {
        scrollContentTo(view, y, reduceMotion === false);
    });

    // Reads the scroller as it is when the check runs: the owner may hand the host a fresh `{ current }` wrapper on
    // every render (scrolling re-renders it), and that must not re-run a check.
    const currentScroller = useEffectEvent((): RevealScroller | null => scroller.current);
    // Reads the visible area as it is when a measurement answers.
    const currentViewport = useEffectEvent((): number => viewport);

    const arrival = pending?.kind === 'arrival' ? pending : null;

    useEffect(() => {
        const view = currentScroller();

        if (arrival === null || view === null || viewport <= 0) {
            return undefined;
        }

        let released = false;

        void measureField(arrival.field, view).then((measure) => {
            if (released || measure === null) {
                return;
            }

            const place = spanTarget({
                top: measure.top - arrival.above,
                bottom: measure.top + measure.height,
                offset: measure.offset,
                viewport,
                keep: REVEAL_GAP_DP,
            });

            if (place !== null) {
                scrollTo(view, place);
                setPending((current) => (current === arrival ? null : current));
            }
        });

        return () => {
            released = true;
        };
    }, [arrival, viewport]);

    const focus = pending?.kind === 'focus' ? pending : null;
    // A list that is open shows its own rows by its own rule, and a focus waits for it to close.
    const listOpen = state.kind !== 'closed';
    const laidOut = viewport > 0;
    // Reads whether a focus can be checked now (a list that closes is no reason to re-check).
    const checkable = useEffectEvent((): boolean => !listOpen && laidOut);

    // Checks a held focus: measures the field and its end, and scrolls the span into the visible area. The re-check is the
    // same check; its one difference is that it scrolls only when the end reads now, so the cook's own scroll stands. Reads
    // the area and the viewport as they are when it runs. Returns the release.
    const checkFocus = useEffectEvent((request: FocusRequest, view: RevealScroller, recheck: boolean): (() => void) => {
        let released = false;
        // Taken before the measurement starts, so a growth that lands while it is in flight is not lost.
        const grewBefore = area.grows;
        // The end (an open row editor's Done and Cancel) is measured with the field; one that cannot be measured is
        // simply absent, and the field is shown alone.
        const { end } = request;

        void Promise.all([measureField(request.field, view), end === undefined ? null : measureField(end, view)]).then(
            ([measure, endMeasure]) => {
                if (released || measure === null) {
                    return;
                }

                const endUnread = end !== undefined && endMeasure === null;

                if (!recheck) {
                    setArea((previous) => armUnreadEnd(previous, grewBefore, endUnread, request));
                } else if (endUnread) {
                    return;
                }

                const viewportNow = currentViewport();
                const endBottom = endMeasure === null ? null : endMeasure.top + endMeasure.height;
                const bottom = focusSpanBottom({
                    top: measure.top,
                    bottom: measure.top + measure.height,
                    endBottom,
                    viewport: viewportNow,
                    keep: REVEAL_GAP_DP,
                });
                const place = spanTarget({
                    top: measure.top,
                    bottom,
                    offset: measure.offset,
                    viewport: viewportNow,
                    keep: REVEAL_GAP_DP,
                });

                if (place !== null) {
                    scrollTo(view, place);
                }
            },
        );

        return () => {
            released = true;
        };
    });

    // A focus is checked when it is held, when the visible area gets shorter, and when a list that stood in its way
    // closes. A taller area or a change of the content checks nothing, so the cook's own scrolling is never undone.
    useEffect(() => {
        const view = currentScroller();

        if (focus === null || view === null || listOpen || !laidOut) {
            return undefined;
        }

        return checkFocus(focus, view, false);
    }, [focus, listOpen, laidOut, area.shrinks]);

    // The one exception to the growth rule: an end the host could not read (the sheet's footer while it is pinned) asks for
    // one re-check on the next growth, because the footer unpins after the last shrink.
    // It re-checks only when `rechecks` advances for the focus that was asked for.
    useEffect(() => {
        const view = currentScroller();

        // The re-check belongs to the focus that asked for it: another focus, or a blur, ends it and starts none.
        if (area.rechecks === 0 || focus === null || area.recheckFor !== focus || view === null || !checkable()) {
            return undefined;
        }

        return checkFocus(focus, view, true);
    }, [area.rechecks, area.recheckFor, focus]);

    // A target is shown once the visible area is laid out: centred, then told it was shown, whether or not anything
    // moved and whether or not it could be measured, because the field's screen-reader cursor depends on neither.
    useEffect(() => {
        if (target === null || !laidOut) {
            return undefined;
        }

        let released = false;
        const view = currentScroller();

        const shown = (): void => {
            if (released) {
                return;
            }

            target.onShown();
            setTarget((current) => (current === target ? null : current));
        };

        if (view === null) {
            shown();
        } else {
            void measureField(target.field, view).then((measure) => {
                const place =
                    measure === null
                        ? null
                        : centreTarget({
                              top: measure.top,
                              height: measure.height,
                              offset: measure.offset,
                              viewport: currentViewport(),
                              keep: TARGET_GAP_DP,
                          });

                if (!released && place !== null) {
                    scrollTo(view, place);
                }

                shown();
            });
        }

        return () => {
            released = true;
        };
    }, [target, laidOut]);

    // A start is placed once the visible area is laid out: its top goes one gap below the area's top, unless its end
    // (the row editor's Done and Cancel) would then be out of view, and the end wins (`startSpanTarget`). A NEAREST start
    // (an editor that closed) is shown only if hidden, by the smallest scroll (`spanTarget`).
    useEffect(() => {
        const view = currentScroller();

        if (start === null || view === null || !laidOut) {
            return undefined;
        }

        let released = false;

        void measureField(start.field, view).then((measure) => {
            if (released) {
                return;
            }

            const place =
                measure === null
                    ? null
                    : (start.kind === 'nearest' ? spanTarget : startSpanTarget)({
                          top: measure.top,
                          bottom: measure.top + measure.height,
                          offset: measure.offset,
                          viewport: currentViewport(),
                          keep: REVEAL_GAP_DP,
                      });

            if (place !== null) {
                scrollTo(view, place);
            }

            setStart((current) => (current === start ? null : current));
        });

        return () => {
            released = true;
        };
    }, [start, laidOut]);

    const onSpacerLayout = (event: LayoutChangeEvent): void => {
        const { y, height } = event.nativeEvent.layout;
        const view = scroller.current;

        dispatch({ kind: 'spacerLaidOut', top: y });

        if (state.kind === 'revealing' && view !== null && spacerHasRoom(state.target, viewport, { y, height })) {
            scrollContentTo(view, state.target, reduceMotion === false);
            dispatch({ kind: 'scrolled', field: state.request.field });
        }
    };

    return {
        revealer,
        onViewportLayout: (event) => {
            const { height } = event.nativeEvent.layout;

            setArea((previous) => areaResized(previous, height));
        },
        spacer:
            state.kind === 'revealing' || state.kind === 'revealed'
                ? { height: spacerHeight(state.target, viewport, state.spacerTop), onLayout: onSpacerLayout }
                : null,
    };
}
