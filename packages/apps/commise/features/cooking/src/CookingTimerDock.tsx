'use client';

/**
 * @module CookingTimerDock — the web timer dock: the frame that holds one row for each timer of this recipe, pinned in
 *     the foot above the Next preview and the actions. The rows share the foot's 16 px gutter with the preview and Back
 *     / Next.
 *
 * Presentational: props → JSX.
 */
import type { FC, ReactNode } from 'react';

/** Props for {@link CookingTimerDock}. */
export interface CookingTimerDockProps {
    /** The rows, chosen by the screen. */
    readonly children: ReactNode;
}

/**
 * The web timer dock.
 *
 * @componentKind render
 */
export const CookingTimerDock: FC<CookingTimerDockProps> = ({ children }) => (
    <div className="flex flex-col gap-2 px-4">{children}</div>
);
