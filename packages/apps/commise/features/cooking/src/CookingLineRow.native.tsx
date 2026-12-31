/**
 * @module CookingLineRow — one line of a cooking step, as the native checkbox the cook ticks.
 *
 * It fits the line to the row width it reads from the device (CL-651): the layout (hanging or inline box), the role, and
 * where a word too wide may break. The checkbox stays the same node when the layout changes, so a screen reader on the
 * row keeps its place.
 *
 * The press is the house `PressScale` with the checkbox role and its checked state, so a held row shrinks like every other
 * house control and a screen reader says "checked" or "not checked". The row is named by the line's own text, because
 * the words it draws may carry break points and, in the inline layout, an empty view.
 */
import { useFocusRequest } from '@commise/ui/focus-request';
import { fitRow } from '@commise/ui/line-fit';
import { PressScale } from '@commise/ui/press-scale';
import { moveScreenReaderFocus } from '@commise/ui/screen-reader-focus';
import { useRef, type FC } from 'react';
import type { View } from 'react-native';

import { LINE_GAP } from './cookingLayout.js';
import { CookingLineRowHanging } from './CookingLineRowHanging.native.js';
import { CookingLineRowInline } from './CookingLineRowInline.native.js';
import type { CookingLineRowProps } from './cookingViewProps.js';
import { LINE_TYPE } from './focusLineType.js';
import { useCookingLineFit } from './useCookingLineFit.native.js';

/** Native's props: the shared ones, plus the screen's request that this row takes the screen-reader cursor. */
export type NativeCookingLineRowProps = CookingLineRowProps & {
    /** The screen asks this row to take the screen-reader cursor. */
    readonly focusRequested?: boolean;
    /** Acknowledges the request, once taken. */
    readonly onFocusHandled?: () => void;
};

/**
 * The native line row.
 *
 * @pattern Adapter — the press handle wraps the platform's screen-reader focus event, an external system with no declarative form
 * @pattern Strategy — `fitRow` picks which layout the checkbox draws
 *
 * @componentKind orchestration
 */
export const CookingLineRow: FC<NativeCookingLineRowProps> = ({
    line: { text, checked, onToggle },
    emphasis,
    focusRequested = false,
    onFocusHandled,
}) => {
    const { rowWidth, textScale } = useCookingLineFit();
    const node = useRef<View>(null);

    useFocusRequest(
        focusRequested,
        () => {
            moveScreenReaderFocus(node.current);
        },
        onFocusHandled,
    );

    const fitted = fitRow(text, rowWidth, LINE_TYPE[emphasis].nativeTypeRole, textScale, LINE_GAP.px);
    const Layout = fitted.hanging ? CookingLineRowHanging : CookingLineRowInline;

    return (
        <PressScale
            ref={node}
            accessibilityRole="checkbox"
            accessibilityLabel={text}
            checked={checked}
            width="fill"
            onPress={onToggle}
        >
            <Layout checked={checked} typeRole={fitted.typeRole} drawnText={fitted.text} />
        </PressScale>
    );
};
