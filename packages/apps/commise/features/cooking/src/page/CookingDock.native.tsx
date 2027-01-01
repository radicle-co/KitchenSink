/**
 * @module page/CookingDock (native) — the foot of a cooking page that has no timer section: the loading page and the
 * message pages. The buttons, which its parent nests, on the dock's surface with the page's pads.
 *
 * @pattern Composite — the surface, the body and the foot nest here through `children`
 */
import type { FC } from 'react';

import { CookingDockFoot } from './CookingDockFoot.native.js';
import { DockBody } from './DockBody.native.js';
import { DockSurface } from './DockSurface.native.js';
import type { CookingDockProps } from './dockProps.js';

/**
 * The dock.
 *
 * @componentKind orchestration
 */
export const CookingDock: FC<Omit<CookingDockProps, 'maxHeight'>> = ({ children, ...surface }) => (
    <DockSurface {...surface}>
        <DockBody>
            <CookingDockFoot>{children}</CookingDockFoot>
        </DockBody>
    </DockSurface>
);
