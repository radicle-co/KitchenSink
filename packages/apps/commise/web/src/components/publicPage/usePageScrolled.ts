'use client';

/**
 * @module publicPage/usePageScrolled — whether the page has moved from its top, read from a sentinel there.
 *
 * @pattern Observer — an `IntersectionObserver` on the sentinel, so no scroll listener runs
 */
import { useEffect, useState, type RefObject } from 'react';

/**
 * @param sentinelRef - A small box at the very top of the page.
 * @returns Whether that box has left the window. `false` on the server and in the first drawing.
 * @sideEffect Observes the sentinel while mounted.
 */
export function usePageScrolled(sentinelRef: RefObject<HTMLElement | null>): boolean {
    const [scrolled, setScrolled] = useState(false);

    useEffect(() => {
        const sentinel = sentinelRef.current;

        if (sentinel === null || typeof IntersectionObserver === 'undefined') {
            return undefined;
        }

        const observer = new IntersectionObserver((entries) => {
            const latest = entries.at(-1);

            if (latest !== undefined) {
                setScrolled(!latest.isIntersecting);
            }
        });

        observer.observe(sentinel);

        return () => {
            observer.disconnect();
        };
    }, [sentinelRef]);

    return scrolled;
}
