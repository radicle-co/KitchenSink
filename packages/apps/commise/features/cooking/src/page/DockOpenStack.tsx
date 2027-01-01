/**
 * @module page/DockOpenStack (web) — the heading and the buttons under the open section.
 *
 * @pattern Policy — the page's layout rule places the parts
 */
import type { FC } from 'react';

import type { CookingDockFootProps } from './dockProps.js';

/**
 * On a narrow sideways page: the heading and the buttons in one row under the open section.
 *
 * @componentKind orchestration
 */
export const DockOpenStack: FC<CookingDockFootProps> = ({ top, children }) => (
    <div className="flex items-center gap-[32px] px-[24px] pb-[12px]" style={{ paddingTop: top }}>
        {children}
    </div>
);
