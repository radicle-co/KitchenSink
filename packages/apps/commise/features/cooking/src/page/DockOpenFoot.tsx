/**
 * @module page/DockOpenFoot (web) — the buttons beside the open section.
 *
 * @pattern Policy — the page's layout rule places the parts
 */
import type { FC } from 'react';

import type { DockPartProps } from './dockProps.js';
import { PAGE_CLASS } from './pageLayout.js';

/**
 * The buttons beside the open section, at the bottom of the dock.
 *
 * @componentKind orchestration
 */
export const DockOpenFoot: FC<DockPartProps> = ({ children }) => (
    <div className={PAGE_CLASS.dockOpenFoot}>{children}</div>
);
