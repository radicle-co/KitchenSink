'use client';

/**
 * @module page/CookingDock — the foot of a cooking page that has no timer section (web): the loading page and the
 * message pages. The buttons, which its parent nests, on the dock's surface with the page's pads.
 *
 * @pattern Policy — the page's layout rule places the parts
 */
import type { FC } from 'react';

import { DockSurface } from './DockSurface.js';
import type { CookingDockProps } from './dockProps.js';
import { PAGE_CLASS } from './pageLayout.js';

/**
 * The dock.
 *
 * @componentKind orchestration
 */
export const CookingDock: FC<Omit<CookingDockProps, 'maxHeight'>> = ({ children, ...surface }) => (
    <DockSurface {...surface}>
        <div className={PAGE_CLASS.dock}>{children}</div>
    </DockSurface>
);
