import type { FC } from 'react';

import type { CookingDockFootProps } from './dockProps.js';

/**
 * What stands beside or under the timer section in a bare dock, with the pads the dock gave up.
 *
 * @componentKind render
 */
export const CookingDockFoot: FC<CookingDockFootProps> = ({ start, end, top, flow = 'column', children }) => (
    <div
        className={flow === 'row' ? 'flex items-center gap-[32px] pb-[12px]' : 'flex min-w-0 flex-col pb-[16px]'}
        style={{ paddingInlineStart: start, paddingInlineEnd: end, paddingTop: top }}
    >
        {children}
    </div>
);
