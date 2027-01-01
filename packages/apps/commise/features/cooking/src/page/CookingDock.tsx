'use client';

/**
 * @module page/CookingDock — the foot of the cooking page (web): the timer section, where there is one, and the two
 * buttons, which its parent nests. It is the measured foot the snackbar draws above.
 */
import { surfaceToneClass } from '@commise/ui/surface-tone';
import type { CSSProperties, FC } from 'react';

import { COOKING_FOOT_ID, useFootRef } from '../CookingFootInsets.js';
import type { CookingDockProps } from './dockProps.js';
import { PAGE_CLASS } from './pageLayout.js';

/** The CSS colour of each ground, for the rule in `PAGE_CLASS.behindDock`. */
const GROUND = {
    paperCalm: 'var(--color-paper-calm)',
    readingGround: 'var(--color-reading-ground)',
} as const satisfies Record<NonNullable<CookingDockProps['beyond']>, string>;

/**
 * The dock.
 *
 * @componentKind orchestration
 */
export const CookingDock: FC<CookingDockProps> = ({ ground, beyond = 'readingGround', children }) => {
    const footRef = useFootRef();

    return (
        <div className={PAGE_CLASS.behindDock} style={{ '--behind-beyond': GROUND[beyond] } as CSSProperties}>
            <div
                ref={footRef}
                id={COOKING_FOOT_ID}
                data-cooking-foot
                className={`relative rounded-t-xl border-t border-raised-edge shadow-up ${PAGE_CLASS.dock} ${surfaceToneClass(ground)}`}
            >
                {children}
            </div>
        </div>
    );
};
