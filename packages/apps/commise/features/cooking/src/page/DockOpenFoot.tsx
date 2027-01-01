/**
 * @module page/DockOpenFoot (web) — the buttons beside the open section.
 */
import type { FC } from 'react';

import type { DockPartProps } from './dockProps.js';
import { PAGE_CLASS } from './pageLayout.js';

/**
 * The buttons beside the open section, at the bottom of the dock.
 *
 * @componentKind render
 */
export const DockOpenFoot: FC<DockPartProps> = ({ children }) => (
    <div className={PAGE_CLASS.dockOpenFoot}>{children}</div>
);
