/**
 * @module @commise/features-account/danger — `EraseDeletedRecipes` (native): "These will be deleted", with one sentence
 * over each reason's recipes. Plain text, nothing focusable, stated before the phrase is typed. Draws nothing for no
 * group.
 */
import { pluralOf } from '@commise/i18n';
import { useLocale, useMessages } from '@commise/i18n/react';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import { accountDangerMessages } from './messages.js';
import type { DeletedRecipesProps } from './model.js';

/**
 * The block.
 *
 * @componentKind render
 */
export const EraseDeletedRecipes: FC<DeletedRecipesProps> = ({ groups }) => {
    const { erase } = useMessages(accountDangerMessages);
    const locale = useLocale();
    const count = groups.reduce((sum, group) => sum + group.recipes.length, 0);

    if (count === 0) {
        return null;
    }

    return (
        <YStack gap="$1">
            <Text role="heading" typeRole="label" color="$ink">
                {erase.deletedHeading}
            </Text>
            <Text typeRole="meta" color="$inkMuted">
                {pluralOf(erase.deletedCount, count, locale)}
            </Text>
            {groups.map((group) => (
                <YStack key={group.reason} gap="$1">
                    <Text typeRole="meta" color="$inkMuted">
                        {pluralOf(erase.deletedReason[group.reason], group.recipes.length, locale)}
                    </Text>
                    {group.recipes.map((recipe) => (
                        <Text key={recipe.id} typeRole="meta" color="$ink">
                            {recipe.title}
                        </Text>
                    ))}
                </YStack>
            ))}
        </YStack>
    );
};
