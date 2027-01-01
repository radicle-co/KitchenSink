'use client';

/**
 * @module page/CookingPage — the surface of the cooking page (web): full screen, the offline notice first, then the
 * header, the reading area and the dock its parent nests. Only the reading area scrolls.
 */
import type { FC } from 'react';

import { useCookingNotice } from '../CookingNoticeSlot.js';
import type { CookingPageProps } from './pageProps.js';

/**
 * The page.
 *
 * @componentKind render
 */
export const CookingPage: FC<CookingPageProps> = ({ busy, children }) => {
    const notice = useCookingNotice();

    return (
        <main
            id="cooking-surface"
            aria-busy={busy ? true : undefined}
            className="flex h-dvh flex-col bg-reading-ground text-ink"
        >
            {notice}
            {children}
        </main>
    );
};
