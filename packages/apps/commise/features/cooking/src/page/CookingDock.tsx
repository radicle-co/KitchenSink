'use client';

/**
 * @module page/CookingDock — the foot of the cooking page (web): the timer section, where there is one, and the two
 * buttons, which its parent nests. It is the measured foot the snackbar draws above.
 */
import type { FC } from 'react';

import { COOKING_FOOT_ID, useFootRef } from '../CookingFootInsets.js';
import type { CookingDockProps } from './dockProps.js';
import { PAGE_CLASS } from './pageLayout.js';

/** Each ground, with the colour of the focus ring that stands on it (spec section 9: amber takes its own). */
const GROUND: Readonly<Record<CookingDockProps['ground'], string>> = {
    paperRaised: 'bg-paper-raised',
    ringing: 'bg-ringing [--cm-ring:var(--color-on-ringing)] [--cm-surface:var(--color-ringing)]',
};

/**
 * The dock.
 *
 * @componentKind orchestration
 */
export const CookingDock: FC<CookingDockProps> = ({ ground, children }) => {
    const footRef = useFootRef();

    return (
        <div
            ref={footRef}
            id={COOKING_FOOT_ID}
            data-cooking-foot
            className={`rounded-t-[28px] shadow-lg ${PAGE_CLASS.dock} ${GROUND[ground]}`}
        >
            {children}
        </div>
    );
};
