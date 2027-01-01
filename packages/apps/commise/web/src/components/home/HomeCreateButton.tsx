'use client';

/**
 * @module home/HomeCreateButton — Home's floating "New recipe" (web): away while the library is read or on the first run,
 * and on a low window with an open dish until the first scroll (D4).
 *
 * @pattern Mediator — the library, the open dishes, the window and the scroller decide one button
 */
import { createButtonAway, LOW_BELOW_REM, useDishOpen } from '@commise/features-cooking/home';
import { RecipeCreateButton } from '@commise/features-recipes';
import { useHomeCreateEntryYields } from '@commise/features-recipes/widget';
import { FAB_FLOATS_FROM_HEIGHT_PX } from '@commise/ui/create-fab';
import { useMediaQuery } from '@commise/ui/media-query';
import { useScrollHost } from '@commise/ui/scroll-host';
import { useEffect, useState, type FC } from 'react';

/** Below the first height the button stands in the page and covers nothing; `em` follows the reader's font size. */
const LOW_WINDOW = `(min-height: ${String(FAB_FLOATS_FROM_HEIGHT_PX)}px) and (max-height: ${String(LOW_BELOW_REM - 0.01)}em)`;

/**
 * Whether the page is taller than the window. Not measured yet counts as "yes".
 *
 * @sideEffect Listens to the window's and the page's size.
 */
function usePageScrolls(): boolean {
    const [scrolls, setScrolls] = useState(true);

    // A subscription to the browser's layout, which has no declarative form.
    useEffect(() => {
        const measure = (): void => {
            setScrolls(document.documentElement.scrollHeight > window.innerHeight);
        };

        const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);

        measure();
        observer?.observe(document.body);
        window.addEventListener('resize', measure);

        return () => {
            observer?.disconnect();
            window.removeEventListener('resize', measure);
        };
    }, []);

    return scrolls;
}

/**
 * Home's create button.
 *
 * @param props - What the button opens.
 * @returns The button, or nothing while it is away.
 * @componentKind orchestration
 */
export const HomeCreateButton: FC<{ readonly onCreateRecipe: () => void }> = ({ onCreateRecipe }) => {
    const libraryYields = useHomeCreateEntryYields();
    const away = createButtonAway({
        dishOpen: useDishOpen(),
        lowWindow: useMediaQuery(LOW_WINDOW),
        atTop: useScrollHost().atTop,
        pageScrolls: usePageScrolls(),
    });

    return <RecipeCreateButton yielded={libraryYields || away} onCreateRecipe={onCreateRecipe} />;
};
