/**
 * @module useSlotRef — the callback ref of the ingredients slot's probe, which `CookingFootInsets` provides and
 * `CookingFrame` sets, so the snackbar host reads two panes from the slot's drawn width.
 */
import { createContext, useContext } from 'react';

export const SlotRefContext = createContext<(node: HTMLElement | null) => void>(() => undefined);

/**
 * The callback ref for the ingredients slot's probe. The frame sets it on a wrapper around the ingredients column, so
 * the host reads two panes from the slot's drawn width; outside a `CookingFootInsets` it does nothing.
 *
 * @returns A stable callback ref.
 */
export function useSlotRef(): (node: HTMLElement | null) => void {
    return useContext(SlotRefContext);
}
