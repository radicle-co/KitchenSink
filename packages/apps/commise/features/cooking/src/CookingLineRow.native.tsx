/**
 * @module CookingLineRow — one line of a cooking step on native: the whole row is ONE checkbox, named by the
 * line's own text, at least the platform touch floor tall, with the box drawn by the design system's glyph, which owns its slot and its size
 * by the role of the line, so the box sits on the first line however the text wraps.
 *
 * The press is the house `PressScale` with the checkbox role and its checked state, so a held row shrinks like every other
 * house control and a screen reader says "checked" or "not checked". The row is named by the line's own text, because
 * the words it draws may carry soft hyphens and, in the inline layout, an empty view.
 *
 * Each line is set in its `LINE_TYPE` entry.
 *
 * Props → JSX, apart from taking the screen-reader cursor when the screen asks (`focusRequested`).
 *
 * @pattern Adapter — the press handle wraps the platform's screen-reader focus event, an external system with no declarative form
 */
import { CheckBoxGlyph, checkBoxSideAt } from '@commise/ui/check-box-glyph';
import { touchFloor } from '@commise/ui/layout';
import type { LineRole } from '@commise/ui/line-fit';
import { useFocusRequest } from '@commise/ui/focus-request';
import { PressScale } from '@commise/ui/press-scale';
import { moveScreenReaderFocus } from '@commise/ui/screen-reader-focus';
import { Text, useTextScale } from '@commise/ui/text';
import { useRef, type FC, type ReactNode } from 'react';
import type { View } from 'react-native';
import { XStack } from 'tamagui';

import type { CookingLineRowProps } from './cookingViewProps.js';
import { LINE_TYPE } from './focusLineType.js';

/** The space between the box and the line's words, in either layout. */
export const LINE_GAP = { px: 12, token: '$3' } as const;

/** Native's props: the shared ones, how the line is drawn, and the screen's request for the screen-reader cursor. */
export type NativeCookingLineRowProps = CookingLineRowProps & {
    /** The role the words are drawn in, when the fit stepped it down. */
    readonly typeRole?: LineRole;
    /** The words as drawn, with soft hyphens where one may break. The row is still named by the line's own text. */
    readonly drawnText?: string;
    readonly focusRequested?: boolean;
    readonly onFocusHandled?: () => void;
};

/** What the pressable checkbox around either layout needs. */
type LineCheckboxProps = Pick<NativeCookingLineRowProps, 'line' | 'focusRequested' | 'onFocusHandled'> & {
    readonly children: ReactNode;
};

/** The row's one checkbox, named by the line's own text, around whichever layout draws it. */
const LineCheckbox: FC<LineCheckboxProps> = ({
    line: { text, checked, onToggle },
    focusRequested = false,
    onFocusHandled,
    children,
}) => {
    const node = useRef<View>(null);

    useFocusRequest(focusRequested, () => moveScreenReaderFocus(node.current), onFocusHandled);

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

/**
 * The native cooking line row, with a hanging indent: the box in its own column beside every line of the words.
 *
 * @componentKind render
 */
export const CookingLineRow: FC<NativeCookingLineRowProps> = ({
    emphasis,
    typeRole = LINE_TYPE[emphasis].nativeTypeRole,
    drawnText,
    ...checkbox
}) => (
    <LineCheckbox {...checkbox}>
        <XStack minHeight={touchFloor()} gap={LINE_GAP.token} alignItems="flex-start" paddingVertical="$2">
            <CheckBoxGlyph checked={checkbox.line.checked} textRole={typeRole} />
            <Text typeRole={typeRole} color={checkbox.line.checked ? '$inkMuted' : '$ink'} flex={1}>
                {drawnText ?? checkbox.line.text}
            </Text>
        </XStack>
    </LineCheckbox>
);

/**
 * The same row with no hanging indent, for a narrow column: the box sits at the start of the first line, and later lines
 * start at the row's edge. An empty inline view holds the box's place, so a first word too wide to sit beside it moves
 * to the next line.
 *
 * @componentKind render
 */
export const CookingLineRowInline: FC<NativeCookingLineRowProps> = ({
    emphasis,
    typeRole = LINE_TYPE[emphasis].nativeTypeRole,
    drawnText,
    ...checkbox
}) => {
    const textScale = useTextScale();

    return (
        <LineCheckbox {...checkbox}>
            <XStack minHeight={touchFloor()} paddingVertical="$2">
                <Text typeRole={typeRole} color={checkbox.line.checked ? '$inkMuted' : '$ink'} flex={1}>
                    <XStack width={checkBoxSideAt(typeRole, textScale) + LINE_GAP.px} height={1} />
                    {drawnText ?? checkbox.line.text}
                </Text>
                <XStack position="absolute" top="$2" left={0}>
                    <CheckBoxGlyph checked={checkbox.line.checked} textRole={typeRole} />
                </XStack>
            </XStack>
        </LineCheckbox>
    );
};
