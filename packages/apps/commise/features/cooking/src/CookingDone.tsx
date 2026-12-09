'use client';

/**
 * @module CookingDone — the web Done body.
 *
 * The title is the page's h1 in the largeTitle role, focusable (`tabIndex={-1}`, `COOKING_DONE_TITLE_ID`). The host moves focus to it when Done opens;
 * after that, the focus-request store asks for it (`COOKING_DONE_TITLE_FOCUS_ID`) when a Cancel or Stop takes the last row
 * off Done. The screen-off line shows
 * only where the screen was kept on. Done's two actions are not here: they are pinned in the foot by
 * `CookingDoneActions`, where Back and Next sit on a step.
 */
import { LARGE_TITLE_CLASS } from '@commise/ui/large-title-header';
import { useFocusTarget } from '@commise/ui/focus-request';
import type { FC } from 'react';

import { COOKING_DONE_TITLE_FOCUS_ID } from './cookingFocusIds.js';
import type { CookingDoneProps } from './cookingViewProps.js';

/** The id of Done's h1, so the orchestration layer can move focus to it. */
export const COOKING_DONE_TITLE_ID = 'cooking-done-title';

/**
 * The web Done body.
 *
 * @componentKind render
 */
export const CookingDone: FC<CookingDoneProps> = ({ title, enjoy, screenNote }) => {
    // The title is a focus target: the store asks for it when a Cancel or Stop takes the last row off Done.
    const focusHandlers = useFocusTarget(COOKING_DONE_TITLE_FOCUS_ID, () => {
        const heading = document.getElementById(COOKING_DONE_TITLE_ID);

        heading?.focus();

        return heading !== null && document.activeElement === heading;
    });

    return (
        <section
            aria-labelledby={COOKING_DONE_TITLE_ID}
            className="flex flex-col items-start gap-3 px-4 py-12 text-start"
        >
            <h1
                id={COOKING_DONE_TITLE_ID}
                tabIndex={-1}
                className={`${LARGE_TITLE_CLASS} focus:outline-none`}
                onFocus={focusHandlers.onFocus}
                onBlur={focusHandlers.onBlur}
            >
                {title}
            </h1>
            <p className="text-body text-ink">{enjoy}</p>
            {screenNote === undefined ? null : <p className="text-meta text-ink-muted">{screenNote}</p>}
        </section>
    );
};
