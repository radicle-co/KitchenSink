import { Button } from '@commise/ui/button';
import type { FC } from 'react';
import { XStack, YStack } from 'tamagui';

import type { FinishButtonsProps } from './sectionProps.js';

/**
 * Back, stop and keep where all three share one row.
 *
 * @componentKind render
 */
export const FinishButtonsRow: FC<FinishButtonsProps> = ({ back, stop, keep }) => (
    <XStack flexWrap="wrap" gap="$2">
        {/* It takes next to nothing of a shared row, and all of its own (D190). */}
        <YStack testID="finish-back" flexGrow={1}>
            <Button icon={back.icon} variant="raised" size="lgSnug" onPress={back.onPress}>
                {back.label}
            </Button>
        </YStack>
        <XStack testID="finish-answers" flexGrow={999} flexWrap="wrap" justifyContent="flex-end" gap="$2">
            <Button variant="raised" size="lgSnug" onPress={stop.onPress}>
                {stop.label}
            </Button>
            <Button size="lgSnug" icon={null} onPress={keep.onPress}>
                {keep.label}
            </Button>
        </XStack>
    </XStack>
);
