/**
 * @module page/CookingDockSection (web) — the place of the timer section in the dock.
 */
import type { FC } from 'react';

import type { DockPartProps } from './dockProps.js';
import { PAGE_CLASS } from './pageLayout.js';

/**
 * The place of the timer section in the dock.
 *
 * @componentKind render
 */
export const CookingDockSection: FC<DockPartProps> = ({ children }) => (
    <div className={PAGE_CLASS.barPlace}>{children}</div>
);
