'use client';

/**
 * @module page/CookingDock — the foot of a cooking page that has no timer section (web): the loading page and the
 * message pages. The buttons, which its parent nests, on the dock's surface with the page's pads.
 */
import type { FC } from 'react';

import { DockSurface } from './DockSurface.js';
import type { CookingDockProps } from './dockProps.js';
import { PAGE_CLASS } from './pageLayout.js';

/**
 * The dock.
 *
 * @componentKind render
 */
export const CookingDock: FC<CookingDockProps> = ({ children, ...surface }) => (
    <DockSurface {...surface}>
        <div className={PAGE_CLASS.dock}>{children}</div>
    </DockSurface>
);
