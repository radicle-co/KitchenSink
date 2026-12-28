/**
 * @module CookingLineRowInline — the native cooking line row with no hanging indent, for a narrow column: the box sits at
 * the start of the first line, and later lines start at the row's edge. An empty inline view holds the box's place, so a
 * first word too wide to sit beside it moves to the next line.
 */
import { CheckBoxGlyph, checkBoxSideAt } from '@commise/ui/check-box-glyph';
import { touchFloor } from '@commise/ui/layout';
import { Text, useTextScale } from '@commise/ui/text';
import type { FC } from 'react';
import { XStack } from 'tamagui';

import { LINE_GAP } from './cookingLayout.js';
import type { NativeCookingLineRowProps } from './CookingLineRow.native.js';
import { LineCheckbox } from './LineCheckbox.native.js';

/**
 * The native cooking line row with the box inline.
 *
 * @pattern Decorator — the row is its layout inside `LineCheckbox`, which adds the press, the role and the name
 *
 * @componentKind orchestration
 */
export const CookingLineRowInline: FC<NativeCookingLineRowProps> = ({ typeRole, drawnText, ...checkbox }) => {
    const textScale = useTextScale();

    return (
        <LineCheckbox {...checkbox}>
            <XStack minHeight={touchFloor()} paddingVertical="$2">
                <Text typeRole={typeRole} color={checkbox.line.checked ? '$inkMuted' : '$ink'} flex={1}>
                    <XStack width={checkBoxSideAt(typeRole, textScale) + LINE_GAP.px} height={1} />
                    {drawnText}
                </Text>
                <XStack position="absolute" top="$2" left={0}>
                    <CheckBoxGlyph checked={checkbox.line.checked} textRole={typeRole} />
                </XStack>
            </XStack>
        </LineCheckbox>
    );
};
