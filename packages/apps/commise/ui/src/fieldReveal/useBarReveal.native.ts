/**
 * @module @commise/ui/field-reveal — what the showing snackbar asks of one scroller host (plan 0014, #642, WCAG
 * 2.4.11): a `clear` request, and the field the host holds focus on, are moved above the bar.
 *
 * A held control moves when it was in sight at the last look and the bar, the scroller's size or its content now puts it
 * under the bar or below the fold; one the cook scrolled away stays. The first bar a request meets moves only what the
 * bar itself covers. A control that needs more room than the content has waits for the host to add it (`needsRoom`).
 *
 * A `clear` that meets no bar within {@link CLEAR_WAIT_MS} is dropped, and one that met a bar ends when that bar leaves:
 * React Native cannot say where the screen-reader cursor is, so an older one may name a control the cook has left.
 *
 * @pattern Observer — re-reads the held requests when the bar, the area or the content changes
 */
import { useCallback, useEffect, useEffectEvent, useState, type RefObject } from 'react';

import { needsClearance, type CoverRect } from '../snackbar/snackbarCover.js';
import type { RevealRequest } from './fieldRevealContext.js';
import { measureCover, measureInScroller, scrollContentTo, type RevealScroller } from './measureField.native.js';
import { spanTarget } from './spanReveal.js';

/** How long a `clear` waits for a bar: only so that a bar laid out just after the focus move still counts. */
const CLEAR_WAIT_MS = 1_000;

/** A request the bar may move: the control the cursor went to, or the field being typed in. */
type BarRequest = Extract<RevealRequest, { readonly kind: 'clear' | 'focus' }>;

/** What the host knew of a held control at the last look. */
interface Look {
    readonly sawBar: boolean;
    readonly inSight: boolean;
}

/** What the host tells the bar's reveal. */
export interface BarRevealInput {
    readonly bar: CoverRect | null;
    /** The field the host holds focus on; `null` when none, or while an open list shows its rows by its own rule. */
    readonly focus: BarRequest | null;
    /** The host's ref to its scroller, read when a look runs. */
    readonly scroller: RefObject<RevealScroller | null>;
    /** The scroller's real height; 0 until laid out. */
    readonly height: number;
    /** The content's height; 0 when the host is never told it, and then a scroll waits for nothing. */
    readonly contentHeight: number;
    /** Whether a scroll animates, as the host's do. */
    readonly animated: boolean;
}

/** What the host gets back. */
export interface BarReveal {
    /** Holds a `clear` request. */
    readonly holdClear: (request: BarRequest) => () => void;
    /** A held control waits for room the content does not have. */
    readonly needsRoom: boolean;
    /** The cook's scroll ended: look again at what is held. */
    readonly onScrollSettled: () => void;
}

/**
 * The bar's part of one scroller host.
 *
 * @param input - The bar, the held focus and the scroller.
 * @returns The `clear` slot, whether room is needed, and the scroll's end.
 * @sideEffect Measures the held controls against the bar and scrolls them above it; runs the `clear` wait's timer.
 */
export function useBarReveal({ bar, focus, scroller, height, contentHeight, animated }: BarRevealInput): BarReveal {
    const [clear, setClear] = useState<BarRequest | null>(null);
    const [needsRoom, setNeedsRoom] = useState(false);
    // Per request, so a new one starts from nothing.
    const [looks] = useState(() => new WeakMap<BarRequest, Look>());
    const [met] = useState(() => new WeakSet<BarRequest>());

    const holdClear = useCallback((request: BarRequest) => {
        setClear(request);

        return () => {
            setClear((current) => (current === request ? null : current));
        };
    }, []);

    const showing = bar !== null;

    useEffect(() => {
        if (clear === null) {
            return undefined;
        }

        if (showing) {
            met.add(clear);

            return undefined;
        }

        const drop = (): void => setClear((current) => (current === clear ? null : current));
        const timer = setTimeout(drop, met.has(clear) ? 0 : CLEAR_WAIT_MS);

        return () => clearTimeout(timer);
    }, [clear, showing, met]);

    /** One look at one control; `move` false only records where it is. */
    const look = useEffectEvent(async (request: BarRequest, move: boolean): Promise<void> => {
        const view = scroller.current;

        if (bar === null || view === null || height <= 0) {
            return;
        }

        const [measure, cover] = await Promise.all([measureInScroller(request.field, view), measureCover(view, bar)]);

        if (measure === null) {
            return;
        }

        // Under the bar, or below it.
        const hidden = needsClearance(measure.rect, { ...bar, bottom: Number.POSITIVE_INFINITY });
        const last = looks.get(request);
        const due = last?.sawBar === true ? last.inSight && hidden : needsClearance(measure.rect, bar);
        const place =
            move && due
                ? spanTarget({
                      top: measure.top,
                      bottom: measure.top + measure.height,
                      offset: measure.offset,
                      viewport: height - cover,
                      keep: 0,
                  })
                : null;

        setNeedsRoom(move && due);

        if (place !== null && contentHeight > 0 && place > contentHeight - height) {
            // The room first; the look stands until the content holds it.
            return;
        }

        looks.set(request, { sawBar: true, inSight: place !== null || !hidden });

        if (place !== null) {
            scrollContentTo(view, place, animated);
        }
    });

    useEffect(() => {
        if (!showing) {
            // The next bar is a first show again.
            [clear, focus].forEach((request) => request !== null && looks.delete(request));

            return;
        }

        [focus, clear].forEach((request) => request !== null && void look(request, true));
    }, [bar, showing, focus, clear, height, contentHeight, looks]);

    const onScrollSettled = (): void => {
        [focus, clear].forEach((request) => request !== null && void settled(request));
    };

    const settled = async (request: BarRequest): Promise<void> => {
        const view = scroller.current;

        if (bar === null || view === null) {
            return;
        }

        const measure = await measureInScroller(request.field, view);

        if (measure !== null) {
            const below = { ...bar, bottom: Number.POSITIVE_INFINITY };
            looks.set(request, { sawBar: true, inSight: !needsClearance(measure.rect, below) });
        }
    };

    return { holdClear, needsRoom: showing && needsRoom, onScrollSettled };
}
