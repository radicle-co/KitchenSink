import { Icon } from '@commise/ui/icon';
import { CARD_COVER_HEIGHT } from '@commise/ui/recipe-cover';
import type { FC } from 'react';
import { YStack } from 'tamagui';

/**
 * The photo of a card that cannot name its recipe.
 *
 * @componentKind render
 */
export const ResumeCardNoPhoto: FC = () => (
    <YStack height={CARD_COVER_HEIGHT} alignItems="center" justifyContent="center" backgroundColor="$surfaceMuted">
        <Icon name="image" size={48} />
    </YStack>
);
