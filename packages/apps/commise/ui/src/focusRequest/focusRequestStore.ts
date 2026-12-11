/**
 * @module @commise/ui/focus-request — the one-slot focus-request store a screen owns.
 *
 * A host raises a request by ID (`request`), the control that carries that ID takes focus and `settle`s it. The slot
 * holds an ID, never an element, so the store adds no ref: the control's own `take` reaches the node it already holds.
 * Controls read it through a boolean selector (`useFocusTarget`), so a request is data in a store rather than a prop
 * that selects behaviour.
 *
 * @pattern Observer — a one-slot store read through `useSyncExternalStore`
 * @pattern Command — a request executed once, then settled
 */

/** The store a screen creates and its controls read. */
export interface FocusRequestStore {
    /** Asks for focus on the control that carries `id`. One slot: the latest request wins. */
    readonly request: (id: string) => void;
    /** Clears the slot, only while it still holds `id`, so a late settle never clears a newer request. */
    readonly settle: (id: string) => void;
    /** Whether `id` is the pending request. */
    readonly isPending: (id: string) => boolean;
    /** A control with a focus id got focus. The store keeps only the id. */
    readonly reportFocus: (id: string) => void;
    /** A control with a focus id lost focus. Clears only while `id` is the focused one. */
    readonly reportBlur: (id: string) => void;
    /** The id of the control that holds focus, or `null`. A snapshot for `useSyncExternalStore`. */
    readonly focusedId: () => string | null;
    /** Calls `listener` after each change. Returns its unsubscribe. */
    readonly subscribe: (listener: () => void) => () => void;
}

/**
 * A store for one screen.
 *
 * @returns An empty store.
 * @sideEffect Holds the pending id and notifies its subscribers.
 */
export function createFocusRequestStore(): FocusRequestStore {
    let pending: string | undefined;
    let focused: string | null = null;
    const listeners = new Set<() => void>();

    const notify = (): void => {
        listeners.forEach((listener) => {
            listener();
        });
    };

    const set = (next: string | undefined): void => {
        if (next === pending) {
            return;
        }

        pending = next;
        notify();
    };

    const setFocused = (next: string | null): void => {
        if (next === focused) {
            return;
        }

        focused = next;
        notify();
    };

    return {
        request: (id) => {
            set(id);
        },
        settle: (id) => {
            if (pending === id) {
                set(undefined);
            }
        },
        isPending: (id) => pending === id,
        reportFocus: (id) => {
            setFocused(id);
        },
        reportBlur: (id) => {
            if (focused === id) {
                setFocused(null);
            }
        },
        focusedId: () => focused,
        subscribe: (listener) => {
            listeners.add(listener);

            return () => {
                listeners.delete(listener);
            };
        },
    };
}
