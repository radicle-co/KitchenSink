/**
 * @module LineCheckbox — the one checkbox a native cooking line row is, around whichever layout draws it. It keeps its
 * identity when the layout changes, so a screen reader on the row keeps its place.
 *
 * The press is the house `PressScale` with the checkbox role and its checked state, so a held row shrinks like every other
 * house control and a screen reader says "checked" or "not checked". The row is named by the line's own text, because
 * the words it draws may carry soft hyphens and, in the inline layout, an empty view.
 *
 * Props → JSX, apart from taking the screen-reader cursor when the screen asks (`focusRequested`).
 */
import { useFocusRequest } from '@commise/ui/focus-request';
import { PressScale } from '@commise/ui/press-scale';
import { moveScreenReaderFocus } from '@commise/ui/screen-reader-focus';
import { useRef, type FC, type ReactNode } from 'react';
import type { View } from 'react-native';

import type { CookingLineRowProps } from './cookingViewProps.js';

/** The line, the screen's request for the screen-reader cursor, and what draws the row. */
export type LineCheckboxProps = Pick<CookingLineRowProps, 'line'> & {
    /** The screen asks this row to take the screen-reader cursor. */
    readonly focusRequested?: boolean;
    /** Acknowledges the request, once taken. */
    readonly onFocusHandled?: () => void;
    /** The layout that draws the line. */
    readonly children: ReactNode;
};

/**
 * The row's one checkbox, named by the line's own text.
 *
 * @pattern Adapter — the press handle wraps the platform's screen-reader focus event, an external system with no declarative form
 * @pattern Decorator — adds the press, the role, the state and the name around any line layout
 *
 * @componentKind render
 */
export const LineCheckbox: FC<LineCheckboxProps> = ({
    line: { text, checked, onToggle },
    focusRequested = false,
    onFocusHandled,
    children,
}) => {
    const node = useRef<View>(null);

    useFocusRequest(
        focusRequested,
        () => {
            moveScreenReaderFocus(node.current);
        },
        onFocusHandled,
    );

    return (
        <PressScale
            ref={node}
            accessibilityRole="checkbox"
            accessibilityLabel={text}
            checked={checked}
            width="fill"
            onPress={onToggle}
        >
            {children}
        </PressScale>
    );
};
