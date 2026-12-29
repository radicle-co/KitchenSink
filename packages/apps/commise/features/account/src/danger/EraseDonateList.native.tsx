/**
 * @module @commise/features-account/danger — `EraseDonateList` (native): the recipes a cook may keep public, as
 * checkbox rows, or the line that says there are none.
 */
import { useMessages } from '@commise/i18n/react';
import { CheckBoxGlyph } from '@commise/ui/check-box-glyph';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { Pressable } from 'react-native';
import { XStack } from 'tamagui';

import { accountDangerMessages } from './messages.js';
import type { DonateListProps } from './model.js';

/**
 * The list. It returns its rows without a box.
 *
 * @componentKind render
 */
export const EraseDonateList: FC<DonateListProps> = ({
    recipes,
    selectedRecipeIds,
    onToggleRecipe,
    disabled = false,
}) => {
    const { erase } = useMessages(accountDangerMessages);
    const selected = new Set(selectedRecipeIds);

    return recipes.length === 0 ? (
        <Text typeRole="meta" color="$inkMuted">
            {erase.donateEmpty}
        </Text>
    ) : (
        recipes.map((recipe) => {
            const checked = selected.has(recipe.id);
            const titleColor = disabled && !checked ? '$inkMuted' : '$ink';

            return (
                <Pressable
                    key={recipe.id}
                    accessibilityRole="checkbox"
                    accessibilityLabel={recipe.title}
                    accessibilityState={{ checked, disabled }}
                    aria-checked={checked}
                    // A disabled row stays in the screen reader's order, and the platform drops its press.
                    disabled={disabled}
                    onPress={() => {
                        onToggleRecipe(recipe.id);
                    }}
                >
                    <XStack gap="$2" alignItems="flex-start" paddingVertical="$1">
                        <CheckBoxGlyph checked={checked} disabled={disabled} textRole="meta" />
                        <Text typeRole="meta" color={titleColor} flex={1}>
                            {recipe.title}
                        </Text>
                    </XStack>
                </Pressable>
            );
        })
    );
};
