/**
 * @module home/ResumeCardTimer — the timer of a card.
 *
 * @pattern Compound Component — one part of the Home card, nested by its orchestrator
 */
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { XStack, YStack } from 'tamagui';

import { TimerLine } from '../timerSection/TimerLine.js';
import type { ResumeTimerView } from './resumeTimerView.js';
import { Name } from './resumeCardStyles.native.js';

/**
 * The timer that matters now: its time, its name, how many there are and the line that empties.
 *
 * @componentKind orchestration
 */
export const ResumeCardTimer: FC<{ readonly timer: ResumeTimerView }> = ({ timer }) => {
    const name = (
        <Name
            key="name"
            typeRole="sectionTitle"
            flexGrow={1}
            flexShrink={1}
            flexBasis={timer.nameBelow ? '100%' : 'auto'}
        >
            {timer.name}
            {timer.note === undefined ? null : (
                <Text typeRole="body" color="$inkMuted">
                    {` ${timer.note}`}
                </Text>
            )}
        </Name>
    );
    const count =
        timer.count === undefined ? null : (
            <Text key="count" typeRole="caption" color="$inkMuted" marginLeft="auto">
                {timer.count}
            </Text>
        );

    return (
        <YStack marginHorizontal={10} marginTop={16} accessible accessibilityLabel={timer.spoken}>
            <XStack flexWrap="wrap" alignItems="baseline" columnGap={14}>
                <Text typeRole="figureLarge" color={timer.paused ? '$inkMuted' : '$ink'}>
                    {timer.time}
                </Text>
                {timer.nameBelow ? [count, name] : [name, count]}
            </XStack>
            <YStack marginTop={8}>
                <TimerLine fraction={timer.fraction} fill={timer.fill} />
            </YStack>
        </YStack>
    );
};
