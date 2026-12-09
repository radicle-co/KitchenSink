'use client';

/**
 * @module CookingFootInsets — tells the app's one snackbar host where the cooking foot starts, so a snackbar (the
 * timer's Undo) draws above the dock and Back / Next instead of over them.
 *
 * The cooking route has no AppShell and no column, so the host keeps centring on the viewport; only the bottom changes.
 * The foot's node reaches the provider through a callback ref held as state, so a foot the frame remounts is followed.
 *
 * Orchestration: holds the foot's node and wraps the provider.
 *
 * @pattern Observer — a `ResizeObserver` over the foot, restarted when the foot is a new node
 * @pattern Adapter — the foot's rectangle, as `PopupInsetsProvider` reads page chrome
 */
import { PopupInsetsProvider, useResizeWatch, type PopupInsets } from '@commise/ui/popup-insets';
import { createContext, useCallback, useContext, useState, type FC, type ReactNode } from 'react';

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
    const watch = useResizeWatch(foot);

    return (
        <FootRefContext value={setFoot}>
            <PopupInsetsProvider reader={reader} watch={watch}>
                {children}
            </PopupInsetsProvider>
        </FootRefContext>
    );
};
