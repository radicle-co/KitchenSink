import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { YStack } from 'tamagui';

/**
 * @componentKind render
 */
export const ResumeOfflineNote: FC<{ readonly message: string }> = ({ message }) => (
    <YStack backgroundColor="$surfaceMuted" borderRadius="$md" paddingHorizontal="$4" paddingVertical="$3">
        <Text typeRole="meta">{message}</Text>
    </YStack>
);
