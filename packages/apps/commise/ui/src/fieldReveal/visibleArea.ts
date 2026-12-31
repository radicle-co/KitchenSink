/**
 * @module @commise/ui/field-reveal: the visible area of a reveal host. It owns the area's height, the count of times it got
 * shorter (a held focus is checked again on each), the count of times it got taller (a growth while a check is in
 * flight is seen), the tallest height since the cook's own scroll, and the one-shot re-check of a focus's unread `end`:
 * idle, armed, due, then idle again. Every transition is a pure function over the whole state.
 *
 * @pattern State (a discriminated union with total transitions)
 */
import type { FocusRequest } from './fieldRevealContext.js';

/**
 * The one-shot re-read of a focus's `end` that a check could not read, as a state machine whose every state names the
 * focus it belongs to. `idle`: nothing waits. `armed`: a check left that focus's end unread, and the next growth asks for
 * the re-check. `due`: the re-check is asked for, and only that focus may run it; `recheckRan` ends it.
 */
type Recheck =
    | { readonly kind: 'idle' }
    | { readonly kind: 'armed'; readonly for: FocusRequest }
    | { readonly kind: 'due'; readonly for: FocusRequest };

/**
 * The scroller's visible area and what the focus check keeps about it: how many times it got shorter and taller, and the
 * re-check of an unread end.
 */
export interface VisibleArea {
    readonly height: number;
    readonly shrinks: number;
    readonly grows: number;
    readonly recheck: Recheck;
    /** The tallest height since the cook's own scroll; `null` until the cook scrolls. */
    readonly tallestSinceCookScroll: number | null;
}

const IDLE: Recheck = { kind: 'idle' };

export const NO_AREA: VisibleArea = { height: 0, shrinks: 0, grows: 0, recheck: IDLE, tallestSinceCookScroll: null };

/**
 * The area after the scroller laid out at `height`. A growth with a re-check armed makes it due.
 *
 * @returns The same object when the height is unchanged. Pure.
 */
export function areaResized(previous: VisibleArea, height: number): VisibleArea {
    if (previous.height === height) {
        return previous;
    }

    const grew = previous.height > 0 && height > previous.height;
    const next = {
        ...previous,
        height,
        shrinks: previous.shrinks + (previous.height > 0 && height < previous.height ? 1 : 0),
        grows: previous.grows + (grew ? 1 : 0),
        tallestSinceCookScroll:
            previous.tallestSinceCookScroll === null ? null : Math.max(previous.tallestSinceCookScroll, height),
    };

    return grew && previous.recheck.kind === 'armed'
        ? { ...next, recheck: { kind: 'due', for: previous.recheck.for } }
        : next;
}

/**
 * The area after an ordinary focus check answered. A check that could not read its end arms the re-check for its focus,
 * or makes it due at once when the area grew while the check was in flight; a check that read it, or has none, disarms.
 *
 * @param previous - The area.
 * @param grewBefore - The growth count when the check started.
 * @param endUnread - Whether the check named an end it could not read.
 * @param request - The focus the check was for.
 * @returns The same object when nothing changes. Pure.
 */
export function armUnreadEnd(
    previous: VisibleArea,
    grewBefore: number,
    endUnread: boolean,
    request: FocusRequest,
): VisibleArea {
    if (!endUnread) {
        return previous.recheck.kind === 'idle' ? previous : { ...previous, recheck: IDLE };
    }

    return { ...previous, recheck: { kind: previous.grows > grewBefore ? 'due' : 'armed', for: request } };
}

/**
 * The area after a focus was released: a re-check that belongs to it goes, so a blur leaves nothing armed.
 *
 * @returns The same object when the re-check belongs to another focus, or there is none. Pure.
 */
export function recheckReleased(previous: VisibleArea, released: FocusRequest): VisibleArea {
    return previous.recheck.kind !== 'idle' && previous.recheck.for === released
        ? { ...previous, recheck: IDLE }
        : previous;
}

/**
 * The area after the re-check of `request` answered: its due re-check is spent, so nothing asks for it again.
 *
 * @returns The same object when no re-check is due for that focus. Pure.
 */
export function recheckRan(previous: VisibleArea, request: FocusRequest): VisibleArea {
    return previous.recheck.kind === 'due' && previous.recheck.for === request
        ? { ...previous, recheck: IDLE }
        : previous;
}

/**
 * The area after the cook scrolled: the record of the tallest height starts again from the height now.
 *
 * @returns The same object when the record already starts there. Pure.
 */
export function cookScrolled(previous: VisibleArea): VisibleArea {
    return previous.tallestSinceCookScroll === previous.height
        ? previous
        : { ...previous, tallestSinceCookScroll: previous.height };
}

/**
 * The area after a new focus or typing: the record of the cook's scroll goes.
 *
 * @returns The same object when there is none. Pure.
 */
export function cookScrollForgotten(previous: VisibleArea): VisibleArea {
    return previous.tallestSinceCookScroll === null ? previous : { ...previous, tallestSinceCookScroll: null };
}
