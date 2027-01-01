/**
 * @module @commise/features-recipes/editor — `RefusedFoodLines` (native): why a public recipe is refused for a food only
 * the cook can see, and the refused lines, each with its own "Open food". It knows no window: no sheet, no title, no
 * close. Whoever shows it nests the ways out as its children.
 */
import { fillTemplate, pluralOf } from '@commise/i18n';
import { useLocale, useMessages } from '@commise/i18n/react';
import { Button } from '@commise/ui/button';
import { Text as DesignText } from '@commise/ui/text';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import { AmountRun } from '../form/AmountRun.native.js';
import { editorMessages } from './messages.js';
import { refusedLineLabel } from './refusedLineText.js';
import type { RefusedFoodLinesProps } from './privateFoodsRefusalSheetProps.js';

/**
 * The reason and the refused lines.
 *
 * @componentKind render
 */
export const RefusedFoodLines: FC<RefusedFoodLinesProps> = ({ lines, onOpenFood, children }) => {
    const { publishRefused: m } = useMessages(editorMessages);
    const locale = useLocale();

    return (
        <YStack gap="$4">
            <DesignText typeRole="body" color="$ink">
                {pluralOf(m.why, lines.length, locale)}
            </DesignText>
            <YStack gap="$3">
                {lines.map((line) => (
                    <YStack key={line.rowId} alignItems="flex-start" gap="$2">
                        <AmountRun amount={line.amount}>{line.words}</AmountRun>
                        <Button
                            variant="secondary"
                            size="md"
                            accessibilityLabel={fillTemplate(m.openFoodName, { line: refusedLineLabel(line) })}
                            onPress={() => onOpenFood(line.foodId)}
                        >
                            {m.openFood}
                        </Button>
                    </YStack>
                ))}
            </YStack>
            {children}
        </YStack>
    );
};
