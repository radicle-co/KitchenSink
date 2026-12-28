/**
 * @module CookingLineRow — one line of a cooking step on native, with a hanging indent: the box in its own column beside
 * every line of the words. The row is at least the platform touch floor tall, and the design system's glyph draws the
 * box, owning its slot and its size by the role of the line, so the box sits on the first line however the text wraps.
 *
 * The line is drawn in the role and words it is handed, as `CookingStep` fitted them.
 */
import { CheckBoxGlyph } from '@commise/ui/check-box-glyph';
import { touchFloor } from '@commise/ui/layout';
import type { LineRole } from '@commise/ui/line-fit';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { XStack } from 'tamagui';

import { LINE_GAP } from './cookingLayout.js';
import { LineCheckbox, type LineCheckboxProps } from './LineCheckbox.native.js';

/** What a native row is handed: the checkbox's own facts, and how the line is drawn. */
export type NativeCookingLineRowProps = Omit<LineCheckboxProps, 'children'> & {
    /** The role the words are drawn in, when the fit stepped it down. */
    readonly typeRole: LineRole;
    /** The words as drawn, with soft hyphens where one may break. The row is still named by the line's own text. */
    readonly drawnText: string;
};

/**
 * The native cooking line row with a hanging indent.
 *
 * @pattern Decorator — the row is its layout inside `LineCheckbox`, which adds the press, the role and the name
 *
 * @componentKind orchestration
 */
export const CookingLineRow: FC<NativeCookingLineRowProps> = ({ typeRole, drawnText, ...checkbox }) => (
    <LineCheckbox {...checkbox}>
        <XStack minHeight={touchFloor()} gap={LINE_GAP.token} alignItems="flex-start" paddingVertical="$2">
            <CheckBoxGlyph checked={checkbox.line.checked} textRole={typeRole} />
            <Text typeRole={typeRole} color={checkbox.line.checked ? '$inkMuted' : '$ink'} flex={1}>
                {drawnText}
            </Text>
        </XStack>
    </LineCheckbox>
);
