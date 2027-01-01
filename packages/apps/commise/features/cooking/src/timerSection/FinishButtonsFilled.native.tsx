import { Button } from '@commise/ui/button';
import type { FC } from 'react';
import { XStack, YStack } from 'tamagui';

import type { FinishButtonsProps } from './sectionProps.js';

/**
 * Back, stop and keep where they need more than one row: each row is filled (D219).
 *
 * @componentKind render
 */
export const FinishButtonsFilled: FC<FinishButtonsProps> = ({ back, stop, keep }) => (
    <YStack gap="$2">
        <YStack testID="finish-back">
            <Button icon={back.icon} variant="raised" size="lgSnug" width="fill" onPress={back.onPress}>
                {back.label}
            </Button>
        </YStack>
        <XStack testID="finish-answers" flexWrap="wrap" gap="$2">
            <YStack testID="finish-share" flexGrow={1}>
                <Button variant="raised" size="lgSnug" width="fill" onPress={stop.onPress}>
                    {stop.label}
                </Button>
            </YStack>
            <YStack testID="finish-share" flexGrow={1}>
                <Button size="lgSnug" width="fill" icon={null} onPress={keep.onPress}>
                    {keep.label}
                </Button>
            </YStack>
        </XStack>
    </YStack>
);
