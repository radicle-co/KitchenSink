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
 * A FOCUS (`kind: 'focus'`, `docs/design/uiOverhaul/specSharedSystem.md` §16.2) is a field the cook is typing in. The
 * host holds it until the field blurs and keeps it inside the visible area by the same smallest scroll, with no blank
 * space. It re-checks each time the visible area gets SHORTER (the keyboard rising, then the pinned footer) and never
 * on a taller area or a change of the content, so the cook's own scrolling is not undone. A host that reports the cook's
 * own scroll (`scrollerEvents`) narrows the re-check: it then scrolls only when the field's bottom edge is below the area
 * now and was inside the tallest area since that scroll, so something covered it. The end's bottom
 * counts the same way when the span to it fits. In every other case the page stays
 * where the cook left it (a header that grows is not a keyboard). A new focus request ends that record, and so does
 * typing (`kind: 'typed'`), which checks and moves nothing by itself. A focus may carry an `end`
 * (an open row editor's Done and Cancel): when the span from the field's top to the end's bottom fits, that span is
 * shown, so the actions land one gap above the keyboard; otherwise the field alone is, and the field wins. An arrival pending on the
 * same host wins (a focus is dropped while one waits, and an arrival replaces a held focus), and a list that is open
 * shows its own rows, so the focus waits for it to close.
 *
 * On the iPhone a held focus is also checked once more when the keyboard has finished rising (`keyboardDidShow`),
 * and only if the area got shorter since the last such event. While the keyboard rises, each step of the shrink can
 * stop the scroll the first check made, and by the end no frame moves. A keyboard change with no shrink since the last
 * such event (emoji) checks nothing. If a footer grew in between, the change does check, and the field the cook types
 * in comes back into view. Android listens to nothing: there the area shrinks AT that event.
 *
 * A TARGET (`kind: 'target'`) is a field a refused Publish named: the host centres it in the visible area (`centreTarget`),
 * once, and then calls `onShown`, where the field moves the screen-reader cursor to itself. `onShown` runs whether or
 * not anything moved and whether or not the field could be measured. A target waits for the visible area to be laid
 * out, replaces an older target, and clears a held focus, so the focus check cannot undo the centring.
 *
 * It holds no ref of its own: it reads the host's scroller ref inside effects and event handlers, never in render.
 *
 * @pattern Facade — one headless hook over the `fitsBelow` and span (`spanReveal.ts`) Specifications, the
 *     `revealReducer` State and the `measureField` Adapter, and an Observer: the iPhone's `keyboardDidShow`
 */
import { useContext, useEffect, useEffectEvent, useReducer, useState, type RefObject } from 'react';
import { Keyboard, Platform, type LayoutChangeEvent } from 'react-native';

import { useReduceMotion } from '../motion/useReduceMotion.native.js';
import { SnackbarBarContext } from '../snackbar/snackbarBarContext.js';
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
import type { LayoutReport } from '../scrollHost/props.js';
import type { FieldRevealer, ListRequest, RevealRequest } from './fieldRevealContext.js';
import { measureCover, measureField, scrollContentTo, type RevealScroller } from './measureField.native.js';
import type { RevealSpacerProps } from './RevealSpacer.native.js';
import { coveredSince, focusSpanBottom, spanTarget, startSpanTarget } from './spanReveal.js';
import { useBarReveal } from './useBarReveal.native.js';

/**
 * The scroller's events of the cook's own scroll. Spread all of them or none: without `onScrollEndDrag` or
 * `onMomentumScrollEnd` the scroll does not end, and a new snackbar moves nothing. A scroller that spreads none never
 * counts as scrolled by the cook.
 */
export interface RevealScrollerEvents {
    /** From here a shorter area brings back only a field it covered. A new focus or typing (`typed`) ends that. */
    readonly onScrollBeginDrag: () => void;
    /** The iPhone's status-bar tap: it reports after the scroll, and no momentum end follows it. */
    readonly onScrollToTop: () => void;
    readonly onScrollEndDrag: () => void;
    readonly onMomentumScrollBegin: () => void;
    readonly onMomentumScrollEnd: () => void;
}

/** What the host renders with. */
export interface FieldRevealHost {
    /** For `FieldRevealContext`. Its identity never changes. */
    readonly revealer: FieldRevealer;
    /** For the scroller's `onLayout`: the visible area. */
    readonly onViewportLayout: (event: LayoutReport) => void;
    readonly scrollerEvents: RevealScrollerEvents;
    /** For the `RevealSpacer` after the scroller's other children; `null` while no reveal needs it. */
    readonly spacer: RevealSpacerProps | null;
    /** For the scroller's `onContentSizeChange`, where the host makes room for the snackbar. */
    readonly onContentSizeChange: (width: number, height: number) => void;
    /** How much of the scroller the bar takes, measured at each change of the bar or the layout; 0 without a bar. */
    readonly cover: number;
    /** A different scroller replaced this one. Stable. */
    readonly endScroll: () => void;
    /** A control waits for room above the bar that the content does not have. */
    readonly needsRoom: boolean;
}

/** A request to show an element once: its start, or only if it is hidden. */
type StartRequest = Extract<RevealRequest, { readonly kind: 'start' | 'nearest' }>;

/** The two requests the host holds in one slot: an arrival waits for a scroll, a focus waits for a blur. */
type PendingRequest = Extract<RevealRequest, { readonly kind: 'arrival' | 'focus' }>;

/**
 * Host field reveals for one scroller.
 *
 * @param scroller - The host's ref to its `ScrollView`.
 * @returns The revealer, the scroller's layout and cook-scroll handlers, and the space's props.
 * @sideEffect Measures a requesting field against the scroller, and scrolls it. On the iPhone it also subscribes to
 *     `keyboardDidShow` while mounted.
 */
export function useFieldRevealHost(scroller: RefObject<RevealScroller | null>): FieldRevealHost {
    const [state, dispatch] = useReducer(revealReducer, REVEAL_CLOSED);
    // The visible area, and how many times it has got SHORTER: a held focus re-checks on each of those and on nothing
    // else, and counting them in state spares a ref to remember the last height. `tallestSinceCookScroll` is `null` until the
    // cook scrolls.
    const [area, setArea] = useState<{
        height: number;
        shrinks: number;
        tallestSinceCookScroll: number | null;
        /** How much of the scroller the bar takes, as last measured; 0 without a bar. */
        cover: number;
        /** Counts the layouts reported while the bar shows: the scroller can move without a change of height. */
        layouts: number;
    }>({
        height: 0,
        shrinks: 0,
        tallestSinceCookScroll: null,
        cover: 0,
        layouts: 0,
    });

    const forgetCookScroll = (): void => {
        setArea((previous) =>
            previous.tallestSinceCookScroll === null ? previous : { ...previous, tallestSinceCookScroll: null },
        );
    };

    // The scroller's real height. The bar's cover is taken off it where fit and placement are decided, and nowhere else:
    // the blank space and the "laid out" gates need the real one.
    const viewport = area.height;
    const bar = useContext(SnackbarBarContext);
    // How many shrinks the area had at the last `keyboardDidShow` (iPhone only). A held focus re-checks when this
    // changes, that is, once per keyboard that made the area shorter, after the last step of the shrink.
    const [settled, setSettled] = useState(0);
    const reduceMotion = useReduceMotion();
    // The request now waiting: an arrival waits for a check that scrolls, a focus for its field to blur. Apart from the
    // list's opening, which it never shares a state with.
    const [pending, setPending] = useState<PendingRequest | null>(null);
    // The target waiting to be shown; one-shot.
    const [target, setTarget] = useState<Extract<RevealRequest, { readonly kind: 'target' }> | null>(null);
    // The element a deep link named, waiting to be put at the top; one-shot.
    const [start, setStart] = useState<StartRequest | null>(null);
    // Reads the reduce-motion answer as it is when the scroll runs; a change of it re-checks nothing.
    const scrollTo = useEffectEvent((view: RevealScroller, y: number): void => {
        scrollContentTo(view, y, reduceMotion === false);
    });
    // Reads the scroller as it is when the check runs: the owner may hand the host a fresh `{ current }` wrapper on
    // every render (scrolling re-renders it), and that must not re-run a check.
    const currentScroller = useEffectEvent((): RevealScroller | null => scroller.current);
    // How much of the scroller the bar takes, measured when a check answers; without a bar nothing is measured.
    const coverNow = useEffectEvent((view: RevealScroller): Promise<number> | number =>
        bar === null ? 0 : measureCover(view, bar),
    );

    // The cover is measured at each change of the bar or of the layout, whatever is held: the record of the cook's
    // scroll is the height the cook can see, and it rises when the bar takes less of it.
    useEffect(() => {
        const view = currentScroller();
        let released = false;

        void Promise.resolve(view === null ? 0 : coverNow(view)).then((cover) => {
            if (released) {
                return undefined;
            }

            setArea((previous) => {
                const seen = previous.height - cover;
                const tallest =
                    previous.tallestSinceCookScroll === null ? null : Math.max(previous.tallestSinceCookScroll, seen);

                return previous.cover === cover && previous.tallestSinceCookScroll === tallest
                    ? previous
                    : { ...previous, cover, tallestSinceCookScroll: tallest };
            });

            return undefined;
        });

        return () => {
            released = true;
        };
    }, [bar, viewport, area.layouts]);
    const focus = pending?.kind === 'focus' ? pending : null;
    // A list that is open shows its own rows by its own rule, and a focus waits for it to close.
    const listOpen = state.kind !== 'closed';
    const { holdClear, dropClear, needsRoom, focusDue, onScrollSettled, ...barReveal } = useBarReveal({
        bar,
        focus: listOpen ? null : focus,
        scroller,
        height: viewport,
        animated: reduceMotion === false,
    });
    const [revealer] = useState(() => {
        // The element the cook was taken to is the one to show, so nothing held earlier may move it again.
        const holdStart = (request: StartRequest): (() => void) => {
            setPending(null);
            dropClear();
            setStart(request);

            return () => {
                setStart((current) => (current === request ? null : current));
            };
        };

        const reveal: FieldRevealer = (request) => {
            switch (request.kind) {
                case 'arrival':
                    // An arrival replaces a focus the host held.
                    dropClear();
                    setPending(request);

                    return () => {
                        setPending((current) => (current === request ? null : current));
                    };

                case 'focus':
                    dropClear();
                    forgetCookScroll();
                    // A focus is dropped while an arrival is pending: the arrival shows the field with its row.
                    setPending((current) => (current?.kind === 'arrival' ? current : request));

                    return () => {
                        setPending((current) => (current === request ? null : current));
                    };

                case 'typed':
                    // Typing says the cook wants the field again. It forgets only: a check here would aim at the
                    // field's bottom and pull the page from a cursor in the middle of a long field.
                    forgetCookScroll();

                    return () => undefined;

                case 'clear':
                    return holdClear(request);

                case 'target':
                    // The field the cook was taken to is the field to show, so nothing held earlier may move it again.
                    setPending(null);
                    dropClear();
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

        void Promise.all([measureField(request.field, view), coverNow(view)]).then(([measure, cover]) => {
            if (measure !== null && !fitsBelow(measure, request.below, viewport - cover)) {
                dispatch({ kind: 'misfit', field: request.field, target: revealTarget(measure) });
            }

            return undefined;
        });
    });
    const armed = state.kind === 'armed' ? state.request : null;

    useEffect(() => {
        if (armed !== null && viewport > 0) {
            check(armed);
        }
    }, [armed, viewport]);

    // Reads the visible area as it is when a measurement answers.
    const currentViewport = useEffectEvent((): number => viewport);
    // Reads the shrink count as it is when the keyboard event arrives.
    const currentShrinks = useEffectEvent((): number => area.shrinks);

    // Reads the record of the cook's scroll as it is when a measurement answers.
    const currentTallestSinceCookScroll = useEffectEvent((): number | null => area.tallestSinceCookScroll);

    // The iPhone's area shrinks at `keyboardWillShow` and `keyboardDidShow` follows it; React Native on Android shrinks
    // it AT `keyboardDidShow`, so a listener there would run a check that is not due and could undo the cook's scroll.
    useEffect(() => {
        if (Platform.OS !== 'ios') {
            return undefined;
        }

        const subscription = Keyboard.addListener('keyboardDidShow', () => {
            setSettled(currentShrinks());
        });

        return () => {
            subscription.remove();
        };
    }, []);

    const arrival = pending?.kind === 'arrival' ? pending : null;

    useEffect(() => {
        const view = currentScroller();

        if (arrival === null || view === null || viewport <= 0) {
            return undefined;
        }

        let released = false;

        void Promise.all([measureField(arrival.field, view), coverNow(view)]).then(([measure, cover]) => {
            if (released || measure === null) {
                return;
            }

            const place = spanTarget({
                top: measure.top - arrival.above,
                bottom: measure.top + measure.height,
                offset: measure.offset,
                viewport: viewport - cover,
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

    const laidOut = viewport > 0;

    // A focus is checked when it is held, when the visible area gets shorter, once more when the iPhone's keyboard has
    // finished rising (`settled`), and when a list that stood in its way closes. A taller area or a change of the
    // content checks nothing, and after the cook's own scroll only a covered bottom edge moves the page.
    useEffect(() => {
        const view = currentScroller();

        if (focus === null || view === null || listOpen || !laidOut) {
            return undefined;
        }

        let released = false;

        // The end (an open row editor's Done and Cancel) is measured with the field; one that cannot be measured is
        // simply absent, and the field is shown alone.
        const { end } = focus;

        void Promise.all([
            measureField(focus.field, view),
            end === undefined ? null : measureField(end, view),
            coverNow(view),
        ]).then(([measure, endMeasure, cover]) => {
            if (released || measure === null) {
                return undefined;
            }

            const viewportNow = currentViewport() - cover;
            const bottomEdge = measure.top + measure.height;

            const endBottom = endMeasure === null ? null : endMeasure.top + endMeasure.height;
            const bottom = focusSpanBottom({
                top: measure.top,
                bottom: bottomEdge,
                endBottom,
                viewport: viewportNow,
                keep: REVEAL_GAP_DP,
            });
            const tallest = currentTallestSinceCookScroll();

            if (
                tallest !== null &&
                !coveredSince({ edge: bottomEdge, viewport: viewportNow, tallest }) &&
                !coveredSince({ edge: bottom, viewport: viewportNow, tallest })
            ) {
                return undefined;
            }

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

            return undefined;
        });

        return () => {
            released = true;
        };
    }, [focus, listOpen, laidOut, area.shrinks, settled, focusDue]);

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
            void Promise.all([measureField(target.field, view), coverNow(view)]).then(([measure, cover]) => {
                const place =
                    measure === null
                        ? null
                        : centreTarget({
                              top: measure.top,
                              height: measure.height,
                              offset: measure.offset,
                              viewport: currentViewport() - cover,
                              keep: TARGET_GAP_DP,
                          });

                if (!released && place !== null) {
                    scrollTo(view, place);
                }

                shown();

                return undefined;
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

        void Promise.all([measureField(start.field, view), coverNow(view)]).then(([measure, cover]) => {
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
                          viewport: currentViewport() - cover,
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

    const onCookScroll = (): void => {
        barReveal.onCookScroll();
        // What the cook can see: the area less the bar. A bar that comes later covers some of it.
        setArea((previous) =>
            previous.tallestSinceCookScroll === previous.height - previous.cover
                ? previous
                : { ...previous, tallestSinceCookScroll: previous.height - previous.cover },
        );
    };

    return {
        revealer,
        needsRoom,
        cover: area.cover,
        scrollerEvents: {
            onScrollBeginDrag: onCookScroll,
            onScrollToTop: () => {
                onCookScroll();
                barReveal.onDragEnd();
            },
            onScrollEndDrag: barReveal.onDragEnd,
            onMomentumScrollBegin: barReveal.onMomentumBegin,
            onMomentumScrollEnd: onScrollSettled,
        },
        endScroll: barReveal.endScroll,
        onContentSizeChange: (_width, height) => {
            barReveal.onContentSizeChange(height);
        },
        onViewportLayout: (event) => {
            const { height } = event.nativeEvent.layout;

            setArea((previous) =>
                previous.height === height && bar === null
                    ? previous
                    : {
                          ...previous,
                          // With a bar, the record rises when its cover at this height is measured.
                          tallestSinceCookScroll:
                              previous.tallestSinceCookScroll === null || bar !== null
                                  ? previous.tallestSinceCookScroll
                                  : Math.max(previous.tallestSinceCookScroll, height),
                          height,
                          layouts: previous.layouts + (bar === null ? 0 : 1),
                          shrinks: previous.shrinks + (previous.height > 0 && height < previous.height ? 1 : 0),
                      },
            );
        },
        spacer:
            state.kind === 'revealing' || state.kind === 'revealed'
                ? { height: spacerHeight(state.target, viewport, state.spacerTop), onLayout: onSpacerLayout }
                : null,
    };
}
