/**
 * @module @commise/ui/snackbar — the snackbar's placement store: where the host draws the snackbar, as the current
 * page's chrome says.
 *
 * The page providers (`PopupInsetsProvider`) register an entry here, with a token, a depth and a reader. The top entry
 * is picked by the same rule as the outlets (`topEntry`): the deepest provider, the latest among equals. The snackbar
 * sits the gap above that page's bottom chrome, and at the base gap when no page provides any. Across the viewport it
 * sits over the content column of the deepest entry that states one (`PageColumn`), and spans the viewport when none
 * does.
 *
 * It re-places when an entry registers or unregisters, when `place()` is called as a snackbar shows, and when an
 * entry's `watch` fires, which it does when what its reader reads changes. A reader measures the page, so it is read
 * only then, never from `getBottom`, which React calls during render. The watch starts when the entry registers and
 * stops when it withdraws, so the store holds no listener of its own. It follows what a watch reports only: a bar that
 * moves without a watch firing (the editor's bar leaving the viewport's foot as the page scrolls, or a viewport that
 * changes height) is read again at the next of the events above.
 *
 * @pattern Observer — a store of the page entries, read by the host through `useSyncExternalStore`
 */
import type { PopupInsetsEntry, PopupInsetsRegistry } from '../popupInsets/popupInsetsRegistry.js';
import { SNACKBAR_GAP } from './props.js';
import { registerOutlet, topEntry, unregisterOutlet, type SnackbarOutletStack } from './snackbarOutlets.js';

/** The placement store. It is the registry the page providers register with. */
export interface SnackbarPlacement extends PopupInsetsRegistry {
    /** The offset from the viewport's foot, in CSS px. Never reads a page. */
    readonly getBottom: () => number;
    /** The offset from the viewport's left edge to the page's content column, in CSS px. Never reads a page. */
    readonly getLeft: () => number;
    /** The offset from the viewport's right edge to the page's content column, in CSS px. */
    readonly getRight: () => number;
    readonly subscribe: (listener: () => void) => () => void;
    /** Re-reads the top page's chrome. Called as a snackbar shows. */
    readonly place: () => void;
    /** Told at every re-placing, moved or not: the page under the bar may have changed. */
    readonly subscribeLooks: (listener: () => void) => () => void;
    /** How many times it has re-placed. */
    readonly getLooks: () => number;
    /** How many times a page's chrome has registered or left. */
    readonly getPages: () => number;
}

/**
 * A placement store for one host.
 *
 * @returns The store.
 * @sideEffect Holds the registered entries and the offset, and notifies its subscribers. Reads a page's reader when it
 *     re-places.
 */
export function createSnackbarPlacement(): SnackbarPlacement {
    let stack: SnackbarOutletStack<PopupInsetsEntry> = [];
    let bottom = SNACKBAR_GAP;
    let left = 0;
    let right = 0;
    let looks = 0;
    let pages = 0;
    const listeners = new Set<() => void>();
    const lookListeners = new Set<() => void>();

    const place = (): void => {
        const top = topEntry(stack);
        // The column is ranked apart from the chrome, by the same rule over the entries that state one.
        const column = topEntry(stack.filter((candidate) => candidate.column !== undefined))?.column?.();
        const next = (top === undefined ? 0 : top.read().bottom) + SNACKBAR_GAP;
        const nextLeft = column?.left ?? 0;
        const nextRight = column?.right ?? 0;

        const moved = next !== bottom || nextLeft !== left || nextRight !== right;

        looks += 1;
        bottom = next;
        left = nextLeft;
        right = nextRight;
        [...(moved ? listeners : []), ...lookListeners].forEach((listener) => {
            listener();
        });
    };

    return {
        getBottom: () => bottom,
        getLeft: () => left,
        getRight: () => right,
        subscribeLooks: (listener) => {
            lookListeners.add(listener);

            return () => {
                lookListeners.delete(listener);
            };
        },
        getLooks: () => looks,
        getPages: () => pages,
        subscribe: (listener) => {
            listeners.add(listener);

            return () => {
                listeners.delete(listener);
            };
        },
        place,
        register: (entry) => {
            stack = registerOutlet(stack, entry);
            const stopWatching = entry.watch?.(place);
            pages += 1;
            place();

            return () => {
                stopWatching?.();
                stack = unregisterOutlet(stack, entry.token);
                pages += 1;
                place();
            };
        },
    };
}
