/**
 * @module @commise/features-account/danger — `EraseConfirmWait` (native): why the confirm action waits, and the word
 * that the wait is over. The visible line is plain text, in the dialog's footer. The words are spoken by one hidden
 * region in the content, mounted and empty before there is anything to say: Android speaks only a change of a region
 * that exists, and the footer mounts again when it moves into the scroller.
 */
import { useMessages } from '@commise/i18n/react';
import { Icon } from '@commise/ui/icon';
import { LiveRegion } from '@commise/ui/live-region';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { XStack } from 'tamagui';

import { accountDangerMessages } from './messages.js';
import type { ConfirmWaitProps } from './model.js';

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

/**
 * What a screen reader hears: the waiting line, then the end of the wait.
 *
 * @componentKind render
 */
export const EraseConfirmWaitAnnouncer: FC<ConfirmWaitProps> = ({ waits, ended, failed }) => {
    const { erase } = useMessages(accountDangerMessages);
    const end = failed ? erase.recipesError : erase.recipesReady;

    return (
        <LiveRegion politeness="polite" visuallyHidden>
            {waits ? erase.confirmWaits : ended ? end : ''}
        </LiveRegion>
    );
};
