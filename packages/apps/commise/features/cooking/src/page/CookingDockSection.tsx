/**
 * @module page/CookingDockSection (web) — the place of the timer section in the dock.
 */
import type { FC } from 'react';

import type { DockPartProps } from './dockProps.js';

/**
 * The place of the timer section in the dock.
 *
 * @componentKind render
 */
export const CookingDockSection: FC<DockPartProps> = ({ children }) => <div className="contents">{children}</div>;
