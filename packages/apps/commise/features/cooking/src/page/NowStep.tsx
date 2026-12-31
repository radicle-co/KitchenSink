/**
 * @module page/NowStep — the current step on web: its number in the margin, then the words its parent nests. CSS takes
 * the number out where the page has no room for it.
 */
import type { FC } from 'react';

import { PAGE_CLASS } from './pageLayout.js';
import type { NowStepProps } from './pageProps.js';

/**
 * The current step.
 *
 * @componentKind render
 */
export const NowStep: FC<NowStepProps> = ({ label, number, children }) => (
    <section aria-label={label} className={`relative flex flex-col gap-2 ${PAGE_CLASS.now}`}>
        {number === undefined ? null : (
            <span
                aria-hidden="true"
                className={`absolute top-0 font-display text-step-text text-action-text ${PAGE_CLASS.number} ${PAGE_CLASS.noNumber}`}
            >
                {number}
            </span>
        )}
        {children}
    </section>
);
