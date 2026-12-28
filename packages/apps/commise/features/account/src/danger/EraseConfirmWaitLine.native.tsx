/**
 * @module @commise/features-account/danger — `EraseConfirmWaitLine` (native): why the confirm action waits, as plain
 * text in the dialog's footer.
 */
import { useMessages } from '@commise/i18n/react';
import { Icon } from '@commise/ui/icon';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { XStack } from 'tamagui';

import { accountDangerMessages } from './messages.js';

/**
 * The waiting line, drawn only while the confirm action waits.
 *
 * @componentKind render
 */
export const EraseConfirmWaitLine: FC = () => {
    const { erase } = useMessages(accountDangerMessages);

    return (
        <XStack gap="$2" alignItems="flex-start" marginBottom="$2">
            <Icon name="info" size={16} tone="inkMuted" />
            <Text typeRole="meta" color="$ink" flex={1}>
                {erase.confirmWaits}
            </Text>
        </XStack>
    );
};
