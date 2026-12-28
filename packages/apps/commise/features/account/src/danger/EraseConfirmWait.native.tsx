/**
 * @module @commise/features-account/danger — `EraseConfirmWait` (native): why the confirm action waits, and the word
 * that the wait is over. Two regions, both mounted and empty before there is anything to say (Android speaks only a
 * change of a region that exists): one is seen, one is only heard, so neither ever switches between the two.
 */
import { useMessages } from '@commise/i18n/react';
import { Icon } from '@commise/ui/icon';
import { LiveRegion } from '@commise/ui/live-region';
import type { FC } from 'react';
import { XStack, YStack } from 'tamagui';

import { accountDangerMessages } from './messages.js';
import type { ConfirmWaitProps } from './model.js';

/**
 * The waiting line and the spoken end of the wait.
 *
 * @componentKind render
 */
export const EraseConfirmWait: FC<ConfirmWaitProps> = ({ waits, ended, failed }) => {
    const { erase } = useMessages(accountDangerMessages);
    const end = failed ? erase.recipesError : erase.recipesReady;

    return (
        <XStack gap="$2" alignItems="flex-start" position={waits ? 'relative' : 'absolute'}>
            {waits ? <Icon name="info" size={16} tone="inkMuted" /> : null}
            <YStack flex={1}>
                <LiveRegion politeness="polite" typeRole="meta" tone="ink">
                    {waits ? erase.confirmWaits : ''}
                </LiveRegion>
                <LiveRegion politeness="polite" visuallyHidden>
                    {ended ? end : ''}
                </LiveRegion>
            </YStack>
        </XStack>
    );
};
