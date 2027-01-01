/**
 * @module BarCountClock.native — the count as a clock before the number, where the words do not fit.
 */
import { Icon } from '@commise/ui/icon';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { XStack } from 'tamagui';

import { BAR_CLOCK_PX } from './barFit.js';
import type { BarCountClockProps } from './sectionProps.js';

/**
 * The count as a clock and a number.
 *
 * @componentKind render
 */
export const BarCountClock: FC<BarCountClockProps> = ({ n, ink }) => (
    <XStack alignItems="center" gap={8} marginStart="auto">
        <Icon name="timer" size={BAR_CLOCK_PX} scaleWith={{ role: 'label' }} tone={ink} />
        <Text typeRole="label" color={ink === 'inkMuted' ? '$inkMuted' : '$onRinging'}>
            {String(n)}
        </Text>
    </XStack>
);
