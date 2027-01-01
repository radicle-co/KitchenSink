'use client';

/**
 * @module page/CookingEnd — the end of the recipe (web), in the reading area: the title, a short word, and whether the
 * screen may sleep again. The two buttons stand in the dock.
 */
import { useFocusTarget } from '@commise/ui/focus-request';
import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import { LARGE_TITLE_CLASS } from '@commise/ui/large-title-header';
import type { FC } from 'react';

import { COOKING_DONE_TITLE_FOCUS_ID } from '../cookingFocusIds.js';
import type { CookingEndProps } from './dockProps.js';
import { PAGE_CLASS } from './pageLayout.js';

/**
 * The end view.
 *
 * @componentKind orchestration
 */
export const CookingEnd: FC<CookingEndProps> = ({ title, words, screenNote }) => {
    // The title is a focus target: the store asks for it when a Cancel or Stop takes the last timer off this view.
    const focusHandlers = useFocusTarget(COOKING_DONE_TITLE_FOCUS_ID, () => {
        const heading = document.getElementById(COOKING_DONE_TITLE_FOCUS_ID);

        heading?.focus();

        return heading !== null && document.activeElement === heading;
    });

    return (
        <section aria-labelledby={COOKING_DONE_TITLE_FOCUS_ID} className={`flex flex-col gap-[12px] ${PAGE_CLASS.end}`}>
            <h1
                id={COOKING_DONE_TITLE_FOCUS_ID}
                tabIndex={-1}
                className={`rounded-md ${LARGE_TITLE_CLASS} focus:outline-none ${FOCUS_RING_CLASS.offset}`}
                onFocus={focusHandlers.onFocus}
                onBlur={focusHandlers.onBlur}
            >
                {title}
            </h1>
            {words === undefined ? null : <p className="text-body text-ink-soft">{words}</p>}
            {screenNote === undefined ? null : <p className="text-meta text-ink-muted">{screenNote}</p>}
        </section>
    );
};
