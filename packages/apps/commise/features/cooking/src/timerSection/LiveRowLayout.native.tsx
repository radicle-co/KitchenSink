import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { XStack, YStack } from 'tamagui';

import type { LiveRowLayoutProps } from './sectionProps.js';
import { TimerLine } from './TimerLine.native.js';

/**
 * A live row: the time, who the timer is, its buttons, and its line under them.
 *
 * @componentKind render
 */
export const LiveRowLayout: FC<LiveRowLayoutProps> = ({ time, name, line, spoken, fraction, fill, children }) => (
    <YStack gap="$2">
        <XStack alignItems="center" gap="$3">
            <XStack accessible aria-label={spoken} flex={1} alignItems="center" gap="$3">
                <Text typeRole="timerFigure" color="$ink">
                    {time}
                </Text>
                <YStack flex={1}>
                    <Text typeRole="bodyStrong" color="$ink">
                        {name}
                    </Text>
                    <Text typeRole="meta" color="$inkMuted">
                        {line}
                    </Text>
                </YStack>
            </XStack>
            {children}
        </XStack>
        <TimerLine fraction={fraction} fill={fill} />
    </YStack>
);
