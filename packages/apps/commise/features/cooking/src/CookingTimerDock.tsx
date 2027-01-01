'use client';

/**
 * @module CookingTimerDock — the web timer dock: the frame that holds one row for each timer of this recipe, in the
 *     page's dock above the actions. The dock gives the side gutter.
 *
 * Props → JSX.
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
    <div className="flex min-w-0 flex-col gap-2">{children}</div>
);
