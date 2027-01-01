/**
 * @module BarName.native — who the closed bar's timer is, and whether it is paused. The factory nests them in the order they
 * stand: beside the time, or on a row of their own after the count.
 */
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { BarNameProps, TimerWordsProps } from './sectionProps.js';

/**
 * The name beside the time.
 *
 * @componentKind render
 */
export const BarName: FC<BarNameProps> = ({ name, nameRole }) => (
    <YStack flexShrink={1}>
        <Text typeRole={nameRole} color="$ink">
            {name}
        </Text>
    </YStack>
);

/**
 * The name on a row of its own.
 *
 * @componentKind render
 */
export const BarNameOwnRow: FC<BarNameProps> = ({ name, nameRole }) => (
    <YStack flexBasis="100%">
        <Text typeRole={nameRole} color="$ink">
            {name}
        </Text>
    </YStack>
);

/**
 * "paused".
 *
 * @componentKind render
 */
export const BarPaused: FC<TimerWordsProps> = ({ words }) => (
    <Text typeRole="bodyStrong" color="$inkSoft">
        {words}
    </Text>
);
