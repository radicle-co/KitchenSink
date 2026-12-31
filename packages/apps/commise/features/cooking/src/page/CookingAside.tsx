'use client';

/**
 * @module page/CookingAside — the ingredients column at the right of a desktop page (web). CSS shows it from 1024 wide;
 * the snackbar host reads two panes from its drawn width.
 */
import { FadingScroller, ScrollerArea } from '@commise/ui/fading-scroller';
import type { FC } from 'react';

import { useSlotRef } from '../useSlotRef.js';
import type { CookingScrollProps } from './pageProps.js';

/**
 * The column.
 *
 * @componentKind orchestration
 */
export const CookingAside: FC<CookingScrollProps> = ({ label, children }) => {
    const slotRef = useSlotRef();

    return (
        <aside
            ref={slotRef}
            aria-label={label}
            className="hidden min-h-0 flex-1 flex-col border-s border-line-rule min-[1024px]:min-[62rem]:flex"
        >
            <FadingScroller label={label}>
                <ScrollerArea ground="readingGround">{children}</ScrollerArea>
            </FadingScroller>
        </aside>
    );
};
