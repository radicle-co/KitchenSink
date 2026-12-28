/**
 * @module @commise/features-account/danger — `EraseDonateList` (native): the recipes a cook may keep public, as checkbox rows, or the line that says there are none.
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
 * The list. It returns its rows without a box: `DialogContent` sets the gap between its direct children.
 *
 * @componentKind render
 */
export const EraseDonateList: FC<DonateListProps> = ({ recipes, selectedRecipeIds, onToggleRecipe }) => {
    const { erase } = useMessages(accountDangerMessages);
    const selected = new Set(selectedRecipeIds);

    return recipes.length === 0 ? (
        <Text typeRole="meta" color="$inkMuted">
            {erase.donateEmpty}
        </Text>
    ) : (
        <>
            {recipes.map((recipe) => {
                const checked = selected.has(recipe.id);

                return (
                    <Pressable
                        key={recipe.id}
                        accessibilityRole="checkbox"
                        accessibilityLabel={recipe.title}
                        accessibilityState={{ checked }}
                        aria-checked={checked}
                        onPress={() => {
                            onToggleRecipe(recipe.id);
                        }}
                    >
                        <XStack gap="$2" alignItems="flex-start" paddingVertical="$1">
                            <CheckBoxGlyph checked={checked} textRole="meta" />
                            <Text typeRole="meta">{recipe.title}</Text>
                        </XStack>
                    </Pressable>
                );
            })}
        </>
    );
};
