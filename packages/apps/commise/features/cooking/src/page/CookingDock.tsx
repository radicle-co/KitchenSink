'use client';

/**
 * @module page/CookingDock — the foot of the cooking page (web): the timer section, where there is one, and the two
 * buttons, which its parent nests. It is the measured foot the snackbar draws above.
 */
import { surfaceToneClass } from '@commise/ui/surface-tone';
import type { FC } from 'react';

import { COOKING_FOOT_ID, useFootRef } from '../CookingFootInsets.js';
import type { CookingDockProps } from './dockProps.js';
import { BEHIND_DOCK_BEYOND_CLASS, PAGE_CLASS } from './pageLayout.js';

/** A bare dock has no pads and no gap: what stands in it pads itself. */
const BARE_CLASS = { column: 'flex flex-col', row: 'flex flex-row items-end' } as const;

/**
 * The dock.
 *
 * @componentKind orchestration
 */
export const CookingDock: FC<CookingDockProps> = ({
    ground,
    beyond = 'readingGround',
    edges = 'padded',
    flow = 'column',
    maxHeight,
    children,
}) => {
    const footRef = useFootRef();

    return (
        <div className={`${PAGE_CLASS.behindDock} ${BEHIND_DOCK_BEYOND_CLASS[beyond]}`}>
            <div
                ref={footRef}
                id={COOKING_FOOT_ID}
                data-cooking-foot
                className={`relative rounded-t-xl border-t border-raised-edge shadow-up ${edges === 'padded' ? PAGE_CLASS.dock : BARE_CLASS[flow]} ${surfaceToneClass(ground)}`}
                style={{ maxHeight }}
            >
                {children}
            </div>
        </div>
    );
};
