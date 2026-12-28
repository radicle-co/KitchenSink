/**
 * @module @commise/features-account/danger — `EraseConfirmWaitLine` (native): why the confirm action waits, as plain
 * text in the dialog's footer.
 */
import { Icon } from '@commise/ui/icon';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { XStack } from 'tamagui';

/**
 * The waiting line; nothing without one.
 *
 * @componentKind render
 */
export const EraseConfirmWaitLine: FC<{ readonly line?: string }> = ({ line }) =>
    line === undefined ? null : (
        <XStack gap="$2" alignItems="flex-start" marginBottom="$2">
            <Icon name="info" size={16} tone="inkMuted" />
            <Text typeRole="meta" color="$ink" flex={1}>
                {line}
            </Text>
        </XStack>
    );
