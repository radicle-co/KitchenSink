/**
 * @module CookingLineRowHanging — the layout of one native cooking line with a hanging indent: the box in its own column beside
 * every line of the words. It is at least the platform touch floor tall, and the design system's glyph draws the box,
 * owning its slot and its size by the role of the line, so the box sits on the first line however the text wraps.
 */
import { CheckBoxGlyph } from '@commise/ui/check-box-glyph';
import { touchFloor } from '@commise/ui/layout';
import type { LineRole } from '@commise/ui/line-fit';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { XStack } from 'tamagui';

import { LINE_GAP } from './cookingLayout.js';

/** What a native line layout draws. */
export interface CookingLineLayoutProps {
    /** Whether the line is ticked: the box draws its check and the words mute. */
    readonly checked: boolean;
    /** The role the words are drawn in, when the fit stepped it down. */
    readonly typeRole: LineRole;
    /** The words as drawn, with their break points. */
    readonly drawnText: string;
}

/**
 * The native cooking line with a hanging indent.
 *
 * @pattern Strategy — the hanging layout of a line
 *
 * @componentKind render
 */
export const CookingLineRowHanging: FC<CookingLineLayoutProps> = ({ checked, typeRole, drawnText }) => (
    <XStack minHeight={touchFloor()} gap={LINE_GAP.token} alignItems="flex-start" paddingVertical="$2">
        <CheckBoxGlyph checked={checked} textRole={typeRole} />
        <Text typeRole={typeRole} color={checked ? '$inkMuted' : '$ink'} flex={1}>
            {drawnText}
        </Text>
    </XStack>
);
