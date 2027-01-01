'use client';

/**
 * @module page/DockSurface — the ground of the cooking page's foot (web): the measured foot the snackbar draws above.
 * It has no pads and no direction: a body that its parent nests has them.
 */
import { surfaceToneClass } from '@commise/ui/surface-tone';
import type { FC } from 'react';

import { COOKING_FOOT_ID, useFootRef } from '../CookingFootInsets.js';
import type { CookingDockProps } from './dockProps.js';
import { BEHIND_DOCK_BEYOND_CLASS, PAGE_CLASS } from './pageLayout.js';

/**
 * The surface.
 *
 * @componentKind orchestration
 */
export const DockSurface: FC<CookingDockProps> = ({ ground, beyond = 'readingGround', maxHeight, children }) => {
    const footRef = useFootRef();

    return (
        <div className={`${PAGE_CLASS.behindDock} ${BEHIND_DOCK_BEYOND_CLASS[beyond]}`}>
            <div
                ref={footRef}
                id={COOKING_FOOT_ID}
                data-cooking-foot
                className={`relative flex flex-col rounded-t-xl border-t border-raised-edge shadow-up ${surfaceToneClass(ground)}`}
                style={{ maxHeight }}
            >
                {children}
            </div>
        </div>
    );
};
