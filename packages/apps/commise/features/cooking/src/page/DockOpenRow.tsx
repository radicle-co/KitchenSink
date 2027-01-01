/**
 * @module page/DockOpenRow (web) — the open section beside the buttons.
 *
 * @pattern Policy — the page's layout rule places the parts
 */
import type { FC } from 'react';

import type { DockPartProps } from './dockProps.js';
import { PAGE_CLASS } from './pageLayout.js';

/**
 * The open section beside the buttons: the section's place stretches, and the buttons stand at the bottom.
 *
 * @componentKind orchestration
 */
export const DockOpenRow: FC<DockPartProps> = ({ children }) => (
    <div className={PAGE_CLASS.dockOpenRow}>{children}</div>
);
