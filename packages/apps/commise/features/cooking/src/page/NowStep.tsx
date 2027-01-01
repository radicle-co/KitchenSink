/**
 * @module page/NowStep — the current step on web: its number in the margin, then the words its parent nests. CSS takes
 * the number out where the page has no room for it.
 *
 * @pattern Policy — `pageLayout` gives the margin of a recipe by its step count
 */
import type { FC } from 'react';

import { pageClass } from './pageLayout.js';
import type { NowStepProps } from './pageProps.js';

/**
 * The current step.
 *
 * @componentKind orchestration
 */
export const NowStep: FC<NowStepProps> = ({ label, number, stepCount, children }) => (
    <section aria-label={label} className={`relative flex flex-col gap-[8px] ${pageClass(stepCount).now}`}>
        {number === undefined ? null : (
            <span
                aria-hidden="true"
                className={`absolute top-0 font-display text-step-text text-action-text ${pageClass(stepCount).number} ${pageClass(stepCount).noNumber}`}
            >
                {number}
            </span>
        )}
        {children}
    </section>
);
