import type { FC } from 'react';

import type { CookingDockSectionProps } from './dockProps.js';

/**
 * The place of the timer section in the dock: its own column where it stands beside the buttons.
 *
 * @componentKind render
 */
export const CookingDockSection: FC<CookingDockSectionProps> = ({ fill, children }) => (
    <div className={fill ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'contents'}>{children}</div>
);
