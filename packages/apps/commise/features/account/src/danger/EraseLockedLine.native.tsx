/**
 * @module @commise/features-account/danger — `EraseLockedLine` (native): why the choice of recipes is locked.
 */
import { Icon } from '@commise/ui/icon';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { XStack } from 'tamagui';

/**
 * A lock and the sentence. It is plain text: the dialog speaks it from its own region.
 *
 * @componentKind render
 */
export const EraseLockedLine: FC<{ readonly line: string }> = ({ line }) => (
    <XStack gap="$3" paddingHorizontal={2} alignItems="flex-start">
        <Icon name="lock" size={20} tone="actionText" scaleWith={{ role: 'caption' }} />
        <Text typeRole="caption" color="$ink" flex={1}>
            {line}
        </Text>
    </XStack>
);
