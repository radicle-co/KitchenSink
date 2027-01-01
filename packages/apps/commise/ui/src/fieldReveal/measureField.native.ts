/**
 * @module @commise/ui/field-reveal — the field reveal's reads and its one write against React Native's layout
 * (`docs/design/rowEditorOpenDecisions.md` E1). The host hook's only contact with the native views, and so its test
 * seam.
 *
 * - The field is measured against the native scroll view, not with `onLayout`: the field sits several levels below the
 *   content, and `onLayout` gives only a position inside its parent. Fabric's `measureLayout` leaves the scroll offset
 *   out (`dom::measureLayout` asks for `includeTransform: false`, so `ScrollViewShadowNode::getContentOriginOffset` is
 *   never applied), so the answer is the field's place in the CONTENT.
 * - The offset is the native scroll view's own `scrollTop`, read in the same callback, from the same scroll view state
 *   (Android writes it on every scroll, `ReactScrollView.java`): the field's top in the visible area is its place in the
 *   content less that offset.
 *
 * @pattern Adapter over React Native's `measureLayout` and `ScrollView.scrollTo`
 */
import type { HostInstance, ScrollView } from 'react-native';

import { scrollTargetTo } from '../scrollHost/scrollTargetTo.js';
import { coverOf, type CoverRect } from '../snackbar/snackbarCover.js';
import type { FieldBox, FieldPlace } from './fieldReveal.js';
import type { RevealTarget } from './fieldRevealContext.js';

/** A native scroll ref: the scroll view's node, or (a list's) the `ScrollView` component around that node. */
type NativeScrollRef = HostInstance | { getNativeScrollRef(): HostInstance | null };

/** What the host uses of its scroller: a `ScrollView`, or a list, which moves by offset. */
export type RevealScroller = { getNativeScrollRef(): NativeScrollRef | null } & (
    Pick<ScrollView, 'scrollTo'> | { scrollToOffset(options: { offset: number; animated?: boolean }): void }
);

/** The scroller's native node, or `null` before it mounts. */
function nodeOf(scroller: RevealScroller): HostInstance | null {
    const ref = scroller.getNativeScrollRef();

    return ref !== null && 'getNativeScrollRef' in ref ? ref.getNativeScrollRef() : ref;
}

/**
 * Whether a scroller can be revealed into: it measures through `getNativeScrollRef` and moves with `scrollTo` or
 * `scrollToOffset`. Lets a screen hand the reveal its `ScrollHost`'s one handle.
 *
 * @param scroller - A screen's scroller handle.
 * @returns Whether it is a {@link RevealScroller}. Pure.
 */
export function isRevealScroller(scroller: object): scroller is RevealScroller {
    return 'getNativeScrollRef' in scroller && ('scrollTo' in scroller || 'scrollToOffset' in scroller);
}

/**
 * A scroller node as the reveal host drives it: the node when it is one, `null` before it mounts or when it is not.
 *
 * @param node - A screen's scroller node, or `null` before it mounts.
 * @returns The node as a {@link RevealScroller}, or `null`. Pure.
 */
export function revealScrollerOf(node: object | null): RevealScroller | null {
    return node !== null && isRevealScroller(node) ? node : null;
}

/** The field's box in the visible area, and the scroll offset it was measured at. */
export type FieldMeasure = FieldBox & FieldPlace;

/**
 * Measure a field against the scroller around it.
 *
 * @param field - The field.
 * @param scroller - The scroller it sits in.
 * @returns The field's box and the offset, or `null` when the scroller is not mounted or the measure fails.
 * @sideEffect Reads native layout.
 */
export function measureField(field: RevealTarget, scroller: RevealScroller): Promise<FieldMeasure | null> {
    const view = nodeOf(scroller);

    if (view === null) {
        return Promise.resolve(null);
    }

    return new Promise((resolve) => {
        field.measureLayout(
            view,
            (_x, y, _width, height) => {
                resolve({ top: y - view.scrollTop, height, offset: view.scrollTop });
            },
            () => {
                resolve(null);
            },
        );
    });
}

/**
 * Measure a node's frame in the window.
 *
 * @param node - A mounted native view. One that left the tree measures empty, which covers nothing.
 * @returns Its edges, in dp.
 * @sideEffect Reads native layout.
 */
export function measureFrameInWindow(node: Pick<HostInstance, 'measureInWindow'>): Promise<CoverRect> {
    return new Promise((resolve) => {
        node.measureInWindow((x, y, width, height) => {
            resolve({ top: y, bottom: y + height, left: x, right: x + width });
        });
    });
}

/** A field measured for the bar: its box in the window, and its place in the scroller. */
export type FieldInScroller = FieldMeasure & { readonly rect: CoverRect };

/**
 * Measure a field in the window, where the snackbar's box is.
 *
 * @param field - The field.
 * @param scroller - The scroller it sits in.
 * @returns The field's box in the window and its place in the scroller, or `null` when either measure fails.
 * @sideEffect Reads native layout.
 */
export function measureInScroller(field: RevealTarget, scroller: RevealScroller): Promise<FieldInScroller | null> {
    const view = nodeOf(scroller);

    if (view === null) {
        return Promise.resolve(null);
    }

    return measureFrameInWindow(view).then(
        (frame) =>
            new Promise((resolve) => {
                field.measureLayout(
                    view,
                    (x, y, width, height) => {
                        const top = y - view.scrollTop;
                        const left = frame.left + x;

                        resolve({
                            rect: { top: frame.top + top, bottom: frame.top + top + height, left, right: left + width },
                            top,
                            height,
                            offset: view.scrollTop,
                        });
                    },
                    () => {
                        resolve(null);
                    },
                );
            }),
    );
}

/**
 * A scroller's frame in the window.
 *
 * @param scroller - The scroller.
 * @returns Its edges, or `null` before it mounts.
 * @sideEffect Reads native layout.
 */
export function measureScrollerFrame(scroller: RevealScroller): Promise<CoverRect | null> {
    const view = nodeOf(scroller);

    return view === null ? Promise.resolve(null) : measureFrameInWindow(view);
}

/**
 * How much of a scroller's foot the bar takes now ({@link coverOf}).
 *
 * @param scroller - The scroller.
 * @param bar - The bar's frame in the window, or `null` when none shows.
 * @returns That height; 0 with no bar or before the scroller mounts.
 * @sideEffect Reads native layout.
 */
export function measureCover(scroller: RevealScroller, bar: CoverRect | null): Promise<number> {
    const view = bar === null ? null : nodeOf(scroller);

    return view === null ? Promise.resolve(0) : measureFrameInWindow(view).then((frame) => coverOf(frame.bottom, bar));
}

/**
 * Scroll the content to an offset.
 *
 * @param scroller - The scroller.
 * @param y - The offset.
 * @param animated - Whether the platform animates the scroll.
 * @sideEffect Scrolls the native scroll view.
 */
export function scrollContentTo(scroller: RevealScroller, y: number, animated: boolean): void {
    scrollTargetTo(scroller, y, animated);
}
