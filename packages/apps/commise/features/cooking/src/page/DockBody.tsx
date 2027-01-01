/**
 * @module page/DockBody (web) — the section and the buttons as the page arranges them.
 *
 * @pattern Policy — the page's layout rule places the parts
 */
import type { FC } from 'react';

import type { DockPartProps } from './dockProps.js';
import { PAGE_CLASS } from './pageLayout.js';

/**
 * The section and the buttons as the page arranges them: one over the other upright, one row where the dock is one.
 *
 * @componentKind orchestration
 */
export const DockBody: FC<DockPartProps> = ({ children }) => <div className={PAGE_CLASS.dockBody}>{children}</div>;
