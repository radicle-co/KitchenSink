/**
 * @module home/HomeCreateButton — Home's floating "New recipe" (mobile): away while the library is read or on the first
 * run, and on a low window with an open dish until the first scroll (D4).
 *
 * @pattern Mediator — the library, the open dishes, the window and the scroller decide one button
 */
import { createButtonAway, LOW_BELOW_REM, useDishOpen } from '@commise/features-cooking/home';
import { RecipeCreateButton } from '@commise/features-recipes';
import { useHomeCreateEntryYields } from '@commise/features-recipes/widget';
import { useScrollHost } from '@commise/ui/scroll-host';
import { isShortWindow } from '@commise/ui/short-window';
import { createContext, useCallback, useContext, useMemo, useState, type FC } from 'react';
import { useWindowDimensions, type LayoutChangeEvent } from 'react-native';

/** Whether Home is taller than its scroller, which the screen that holds the scroller provides. */
export const PageScrollsContext = createContext(true);

/** What Home's scroller reports of itself. */
export interface PageMeasure {
    readonly onLayout: (event: Pick<LayoutChangeEvent, 'nativeEvent'>) => void;
    readonly onContentSizeChange: (width: number, height: number) => void;
}

/**
 * Whether Home is taller than its scroller. Not measured yet counts as "yes".
 *
 * @returns The answer, and what the scroller calls.
 */
export function usePageScrolls(): { readonly scrolls: boolean; readonly measure: PageMeasure } {
    const [own, setOwn] = useState<number>();
    const [content, setContent] = useState<number>();
    const onLayout = useCallback((event: Pick<LayoutChangeEvent, 'nativeEvent'>) => {
        setOwn(event.nativeEvent.layout.height);
    }, []);
    const onContentSizeChange = useCallback((_width: number, height: number) => {
        setContent(height);
    }, []);
    const measure = useMemo(() => ({ onLayout, onContentSizeChange }), [onLayout, onContentSizeChange]);

    return { scrolls: own === undefined || content === undefined || content > own, measure };
}

/** Props for {@link HomeCreateButton}. */
export interface HomeCreateButtonProps {
    readonly onCreateRecipe: () => void;
}

/**
 * Home's create button.
 *
 * @param props - What the button opens.
 * @returns The button, or nothing while it is away.
 * @componentKind orchestration
 */
export const HomeCreateButton: FC<HomeCreateButtonProps> = ({ onCreateRecipe }) => {
    const { height, fontScale } = useWindowDimensions();
    const libraryYields = useHomeCreateEntryYields();
    const away = createButtonAway({
        dishOpen: useDishOpen(),
        lowWindow: isShortWindow(height, fontScale, LOW_BELOW_REM),
        atTop: useScrollHost().atTop,
        pageScrolls: useContext(PageScrollsContext),
    });

    return <RecipeCreateButton yielded={libraryYields || away} onCreateRecipe={onCreateRecipe} />;
};
