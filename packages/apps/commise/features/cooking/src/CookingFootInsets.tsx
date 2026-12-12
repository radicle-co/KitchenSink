'use client';

/**
 * @module CookingFootInsets — tells the app's one snackbar host where the cooking foot starts, so a snackbar (the
 * timer's Undo) draws above the dock and Back / Next instead of over them.
 *
 * The cooking route has no AppShell, and it draws its own column, so it states that column: where two panes draw, the
 * band the bar fills over the step column (`stepColumnBandOf`); where one pane draws (Done, a step with no ingredients,
 * or the band under which the ingredients slot is hidden) it states the whole viewport, so the bar sits as it does on a
 * route that states none. Two panes are read from the layout actually drawn: the ingredients slot has width.
 * The foot's and the slot's nodes reach the provider through callback refs held as state, so a node the frame remounts
 * is followed.
 *
 * A change of the root font size while a bar shows is not watched: the bar is re-placed at the next `place()`.
 *
 * It holds the foot's and the slot's nodes and wraps the provider.
 *
 * @pattern Observer — one `ResizeObserver` over the foot, the slot and the root element, restarted when a node is new
 * @pattern Adapter — the foot's rectangle, as `PopupInsetsProvider` reads page chrome
 */
import { PopupInsetsProvider, useResizeWatchAll, type PageColumn, type PopupInsets } from '@commise/ui/popup-insets';
import { createContext, useCallback, useContext, useMemo, useState, type FC, type ReactNode } from 'react';

import { stepColumnBandOf } from './stepColumnBand.js';

/** The id of the foot the frame draws: the Back / forward row, with the timer dock above it while a timer runs. */
export const COOKING_FOOT_ID = 'cooking-foot';

/**
 * The room to keep clear for the foot.
 *
 * @param measure - The foot's top edge and the viewport's height, in CSS px. `footTop` is `undefined` when no foot draws.
 * @returns Nothing at the top, and at the bottom the distance from the foot's top edge to the viewport's bottom, or 0
 *   when there is no foot or it starts below the viewport. Pure.
 */
export function footInsetsOf({
    footTop,
    viewportHeight,
}: {
    readonly footTop: number | undefined;
    readonly viewportHeight: number;
}): PopupInsets {
    return { top: 0, bottom: footTop === undefined || footTop >= viewportHeight ? 0 : viewportHeight - footTop };
}

const FootRefContext = createContext<(node: HTMLElement | null) => void>(() => undefined);

/**
 * The callback ref for the foot's node. The frame sets it on the foot, so the host follows the foot when the frame
 * remounts it; outside a `CookingFootInsets` (the loading frame) it does nothing, and that foot is unwatched on purpose.
 *
 * @returns A stable callback ref.
 */
export function useFootRef(): (node: HTMLElement | null) => void {
    return useContext(FootRefContext);
}

const SlotRefContext = createContext<(node: HTMLElement | null) => void>(() => undefined);

/**
 * The callback ref for the ingredients slot's probe. The frame sets it on a wrapper around the ingredients column, so
 * the host reads two panes from the slot's drawn width; outside a `CookingFootInsets` it does nothing.
 *
 * @returns A stable callback ref.
 */
export function useSlotRef(): (node: HTMLElement | null) => void {
    return useContext(SlotRefContext);
}

/**
 * The cooking screen's foot, as the snackbar host reads it.
 *
 * @componentKind orchestration
 */
export const CookingFootInsets: FC<{ readonly children: ReactNode }> = ({ children }) => {
    // The foot's node, held as state, so a remounted foot (the step to Done swaps the frame's tree) changes the reader and
    // the watch, and the provider registers them again.
    const [foot, setFoot] = useState<HTMLElement | null>(null);
    const reader = useCallback(
        (): PopupInsets =>
            footInsetsOf({
                footTop: foot?.getBoundingClientRect().top,
                viewportHeight: document.documentElement.clientHeight,
            }),
        [foot],
    );
    const [slot, setSlot] = useState<HTMLElement | null>(null);
    // Read only when the host places, on the client, so the server render never touches `document`.
    const column = useCallback((): PageColumn => {
        const footBox = foot?.getBoundingClientRect();
        const root = document.documentElement;

        return stepColumnBandOf({
            footLeft: footBox?.left ?? 0,
            footWidth: footBox?.width ?? 0,
            viewportWidth: root.clientWidth,
            remPx: parseFloat(getComputedStyle(root).fontSize),
            twoPane: slot !== null && slot.getBoundingClientRect().width > 0,
        });
    }, [foot, slot]);
    // The root element resizes with the viewport, which covers the column sliding without resizing above its cap.
    const nodes = useMemo(() => (foot === null ? [] : [foot, slot, foot.ownerDocument.documentElement]), [foot, slot]);
    const watch = useResizeWatchAll(nodes);

    return (
        <FootRefContext value={setFoot}>
            <SlotRefContext value={setSlot}>
                <PopupInsetsProvider reader={reader} watch={watch} column={column}>
                    {children}
                </PopupInsetsProvider>
            </SlotRefContext>
        </FootRefContext>
    );
};
