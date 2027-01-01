/**
 * @module page/CookingDockFoot (web) — the place of the buttons in the dock.
 *
 * @pattern Policy — the page's layout rule places the parts
 */
import type { FC } from 'react';

import type { CookingDockFootProps } from './dockProps.js';
import { PAGE_CLASS } from './pageLayout.js';

/**
 * The place of the buttons in `DockBody`: upright with the dock's pads; in a one-row dock it is no box at all.
 *
 * @componentKind orchestration
 */
export const CookingDockFoot: FC<CookingDockFootProps> = ({ top, children }) => (
    <div className={PAGE_CLASS.dockFoot} style={{ paddingTop: top }}>
        {children}
    </div>
);
