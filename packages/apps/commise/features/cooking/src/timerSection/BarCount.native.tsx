/**
 * @module BarCount.native — the count at the end of a closed bar: the words, or a clock before the number where the
 * words do not fit.
 */
import { Icon } from '@commise/ui/icon';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { XStack } from 'tamagui';

import { BAR_CLOCK_PX } from './barFit.js';
import type { BarCountClockProps, BarCountWordsProps } from './sectionProps.js';

const INK = { inkMuted: '$inkMuted', onRinging: '$onRinging' } as const;

/**
 * The count in words.
 *
 * @componentKind render
 */
export const BarCountWords: FC<BarCountWordsProps> = ({ text, ink }) => (
    <Text typeRole="label" color={INK[ink]} marginStart="auto">
        {text}
    </Text>
);

/**
 * The count as a clock and a number.
 *
 * @componentKind render
 */
export const BarCountClock: FC<BarCountClockProps> = ({ n, ink }) => (
    <XStack alignItems="center" gap={8} marginStart="auto">
        <Icon name="timer" size={BAR_CLOCK_PX} scaleWith={{ role: 'label' }} tone={ink} />
        <Text typeRole="label" color={INK[ink]}>
            {String(n)}
        </Text>
    </XStack>
);
