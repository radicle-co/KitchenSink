/**
 * @module page/DockOpenSection (web) — the place of the open section beside the buttons.
 */
import type { FC } from 'react';

import type { DockOpenSectionProps } from './dockProps.js';

/**
 * The open section's place beside the buttons: as wide as the page says, and no higher than the dock.
 *
 * @componentKind render
 */
export const DockOpenSection: FC<DockOpenSectionProps> = ({ width, children }) => (
    <div className="flex min-h-0 min-w-0 shrink flex-col" style={{ width }}>
        {children}
    </div>
);
