/**
 * @module page/CookingDockFoot (web) — the place of the buttons in the dock.
 */
import type { FC } from 'react';

import type { CookingDockFootProps } from './dockProps.js';
import { PAGE_CLASS } from './pageLayout.js';

/**
 * The place of the buttons in `DockBody`: upright with the dock's pads. In a sideways row it holds the buttons' least width, also
 * for the question, whose long words would take the timer section's place. On a desktop it is no box at all.
 *
 * @componentKind render
 */
export const CookingDockFoot: FC<CookingDockFootProps> = ({ top, children }) => (
    <div className={PAGE_CLASS.dockFoot} style={{ paddingTop: top }}>
        {children}
    </div>
);
