/**
 * @module @commise/features-account/danger — `EraseConfirmWaitLine` (native): the line at the button (why it waits, or
 * what a press deletes), as plain text in the dialog's footer.
 */
import { Icon } from '@commise/ui/icon';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { XStack } from 'tamagui';

/**
 * The line at the button.
 *
 * @componentKind render
 */
export const EraseConfirmWaitLine: FC<{ readonly line: string }> = ({ line }) => (
    <XStack gap="$2" alignItems="flex-start" marginBottom="$2">
        <Icon name="info" size={16} tone="inkMuted" />
        <Text typeRole="meta" color="$ink" flex={1}>
            {line}
        </Text>
    </XStack>
);
