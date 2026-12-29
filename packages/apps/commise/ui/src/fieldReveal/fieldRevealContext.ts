/**
 * @module @commise/ui/field-reveal — how a native field asks the scroller around it to show the field and what opens
 * below it (`docs/design/rowEditorOpenDecisions.md` E1, item 7 condition 2). The native sibling of `PopupInsets`.
 *
 * A field cannot see the scroller it sits in, and the scroller cannot see the fields inside it, so the scroller's host
 * publishes a REVEALER: a function the field calls when its list opens. The field says how much room it needs below it;
 * the host decides whether to scroll. A screen that provides no revealer gets the default, which does nothing.
 *
 * @pattern Dependency Injection through a React context — the host provides the revealer, the field consumes it, and
 *     neither imports the other
 * @pattern Null Object — the default revealer asks nothing and releases nothing
 * @pattern Decorator — `withRevealEnd` wraps a revealer and adds the end to the focus requests passing through
 */
import { createContext } from 'react';
import type { HostInstance } from 'react-native';

/** The field the host measures: only `measureLayout` is read. */
export type RevealTarget = Pick<HostInstance, 'measureLayout'>;

/**
 * One request to the scroller around a field. The kinds share a field and nothing else, so each carries only what it
 * needs (`docs/design/uiOverhaul/specSharedSystem.md` §16.3).
 *
 * - A `list` is the field and the list that opened below it, shown by laying out blank space and scrolling the field
 *   to the top. `below` is the dp the field needs below it, from its own layout constants (the list's margin, padding
 *   and rows).
 * - An `arrival` is a row that just arrived straight above the field, shown with the field by the smallest scroll, and
 *   never with blank space (`docs/design/uiOverhaul/ingredientArrival.md`). `above` is the dp from the top of the row
 *   that arrived to the top of the field.
 * - A `focus` is a field the cook is typing in: the host keeps it inside the visible area for as long as it is held,
 *   and checks again each time the visible area gets shorter (the keyboard rising, then the pinned footer). An `end`
 *   is the bottom of what the field sits in (an open row editor, down to its Done and Cancel): when the field and the
 *   end fit in the visible area together, the host shows both, and otherwise the field alone (the field wins).
 * - A `typed` says the cook changed the text of a field. It asks for nothing to move: a host that recorded the cook's
 *   own scroll forgets it, so the next check holds the field again.
 * - A `start` is an element a deep link named (`ScrollHost.scrollToStart`): the host scrolls its top to the top of the
 *   visible area, once. It asks for no screen-reader cursor: the element's own sheet or notice owns that.
 * - A `nearest` is an element the screen asked to show only if it is hidden (`ScrollHost.showIfHidden`): the host
 *   scrolls it by the smallest amount that shows it, once, and not at all when it already shows. It asks for no cursor
 *   either.
 * - A `clear` is a control the screen-reader cursor was moved to: while the snackbar shows, the host keeps it above the
 *   bar (`useBarReveal`). It asks for nothing without a bar.
 * - A `target` is a field the screen named, a refused Publish's or a refused Done's: the host scrolls it to the middle
 *   of the visible area, once, and then calls `onShown`, where the field moves the screen-reader cursor to itself.
 *
 * @notWireShape a field's in-process request to the scroller around it; never serialised or sent anywhere
 */
export type RevealRequest =
    | { readonly kind: 'list'; readonly field: RevealTarget; readonly below: number }
    | { readonly kind: 'arrival'; readonly field: RevealTarget; readonly above: number }
    | { readonly kind: 'focus'; readonly field: RevealTarget; readonly end?: RevealTarget }
    | { readonly kind: 'typed'; readonly field: RevealTarget }
    | { readonly kind: 'target'; readonly field: RevealTarget; readonly onShown: () => void }
    | { readonly kind: 'start'; readonly field: RevealTarget }
    | { readonly kind: 'nearest'; readonly field: RevealTarget }
    | { readonly kind: 'clear'; readonly field: RevealTarget };

/** The request of a field's list: the one kind the opening's reducer holds. */
export type ListRequest = Extract<RevealRequest, { readonly kind: 'list' }>;

/**
 * Ask the host to show the field and the room below it. Called from an effect or, for `typed`, from a change event,
 * never in render. Returns the release.
 */
export type FieldRevealer = (request: RevealRequest) => () => void;

/**
 * A revealer that gives every `focus` request the `end` of what the fields sit in, and passes every other request
 * through untouched. Pure: it only wraps the parent revealer.
 *
 * @param reveal - The revealer the wrapped fields would otherwise call.
 * @param end - The element whose bottom must show with the focused field (an open row editor).
 * @returns A revealer for the fields inside that element.
 */
export function withRevealEnd(reveal: FieldRevealer, end: RevealTarget): FieldRevealer {
    return (request) => reveal(request.kind === 'focus' ? { ...request, end } : request);
}

/** Releases nothing. */
const RELEASE_NOTHING = (): void => undefined;

/**
 * The revealer of a field no scroller can show: it asks nothing and releases nothing. A `target` still hears that it was
 * shown, at once: a field under a `Modal` has no host to scroll it, and would otherwise never get the screen-reader cursor.
 */
export const revealNothing: FieldRevealer = (request) => {
    if (request.kind === 'target') {
        request.onShown();
    }

    return RELEASE_NOTHING;
};

/** The host's revealer. The default does nothing. */
export const FieldRevealContext = createContext<FieldRevealer>(revealNothing);
