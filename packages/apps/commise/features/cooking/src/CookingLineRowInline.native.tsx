/**
 * @module CookingLineRowInline — the layout of one native cooking line with no hanging indent, for a narrow column: the
 * box sits at the start of the first line, and later lines start at the row's edge. An empty inline view holds the box's
 * place, so a first word too wide to sit beside it moves to the next line.
 */
import { CheckBoxGlyph } from '@commise/ui/check-box-glyph';
import { touchFloor } from '@commise/ui/layout';
import { androidHyphenation, boxRoomAt, ZERO_WIDTH_SPACE } from '@commise/ui/line-fit';
import { Text, useTextScale } from '@commise/ui/text';
import type { FC } from 'react';
import { Platform } from 'react-native';
import { XStack } from 'tamagui';

import { LINE_GAP } from './cookingLayout.js';
import type { CookingLineLayoutProps } from './CookingLineRowHanging.native.js';

/**
 * The native cooking line with the box inline.
 *
 * Orchestration because the design system's `Text` is handed an element child, the spacer.
 *
 * @pattern Strategy — the inline layout of a line, for a column too narrow to indent
 *
 * @componentKind orchestration
 */
export const CookingLineRowInline: FC<CookingLineLayoutProps> = ({ checked, typeRole, drawnText }) => {
    const textScale = useTextScale();

    return (
        <XStack minHeight={touchFloor()} paddingVertical="$2">
            <Text
                typeRole={typeRole}
                color={checked ? '$inkMuted' : '$ink'}
                flex={1}
                android_hyphenationFrequency={androidHyphenation(drawnText)}
            >
                {/* iOS takes the line height from the first character; Android was seen to lose its hyphens with one. */}
                {Platform.OS === 'ios' ? ZERO_WIDTH_SPACE : null}
                <XStack width={boxRoomAt(typeRole, textScale, LINE_GAP.px)} height={1} />
                {drawnText}
            </Text>
            <XStack position="absolute" top="$2" left={0}>
                <CheckBoxGlyph checked={checked} textRole={typeRole} />
            </XStack>
        </XStack>
    );
};
