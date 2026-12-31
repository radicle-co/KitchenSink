'use client';

/**
 * @module page/CookingDock — the foot of the cooking page (web): the timer section, where there is one, and the two
 * buttons, which its parent nests. It is the measured foot the snackbar draws above.
 */
import type { FC } from 'react';

import { COOKING_FOOT_ID, useFootRef } from '../CookingFootInsets.js';
import type { CookingDockProps } from './dockProps.js';

/** Each ground, with the colour of the focus ring that stands on it (spec section 9: amber takes its own). */
const GROUND: Readonly<Record<CookingDockProps['ground'], string>> = {
    paperRaised: 'bg-paper-raised',
    ringing: 'bg-ringing [--cm-ring:var(--color-on-ringing)] [--cm-surface:var(--color-ringing)]',
};

const ROW =
    'flex flex-col gap-[16px] rounded-t-[28px] p-[16px] shadow-lg ' +
    '[@media(min-width:640px)_and_(max-height:416px)]:flex-row ' +
    '[@media(min-width:640px)_and_(max-height:416px)]:items-center ' +
    'min-[1024px]:min-[62rem]:grid min-[1024px]:min-[62rem]:grid-cols-[640px_1fr] min-[1024px]:min-[62rem]:items-center ' +
    'min-[1024px]:min-[62rem]:gap-x-[64px] min-[1024px]:min-[62rem]:px-[32px]';

/**
 * The dock.
 *
 * @componentKind render
 */
export const CookingDock: FC<CookingDockProps> = ({ ground, children }) => {
    const footRef = useFootRef();

    return (
        <div ref={footRef} id={COOKING_FOOT_ID} data-cooking-foot className={`${ROW} ${GROUND[ground]}`}>
            {children}
        </div>
    );
};
