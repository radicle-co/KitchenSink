/**
 * @module page/CookingDockSingle — the place of the dock's one button: where the pair stands, so the main button never
 * changes its side (D206).
 *
 * @pattern Template — the pair's place around the host's button
 */
import type { FC, ReactNode } from 'react';

import { PAGE_CLASS } from './pageLayout.js';

/**
 * The one button's place.
 *
 * @componentKind orchestration
 */
export const CookingDockSingle: FC<{ readonly children: ReactNode }> = ({ children }) => (
    <div className={PAGE_CLASS.pair}>
        <div className="flex grow flex-col">{children}</div>
    </div>
);
