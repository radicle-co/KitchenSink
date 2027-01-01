import { PressScale } from '@commise/ui/press-scale';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { XStack, YStack } from 'tamagui';

import { GrabBar } from './GrabBar.native.js';
import type { TimerBarProps } from './sectionProps.js';
import { TimerLine } from './TimerLine.native.js';
import { TIMER_SECTION_FOCUS_ID } from './timerFocusIds.js';
import { useTimerFocus } from './useTimerFocus.native.js';

/**
 * The closed section of a running or paused timer: one button that opens the tray.
 *
 * @componentKind render
 */
export const TimerBar: FC<TimerBarProps> = ({
    time,
    name,
    nameRole,
    nameOwnRow,
    pausedWord,
    fraction,
    children,
    spoken,
    onPress,
    side,
}) => (
    <PressScale
        width="fill"
        expanded={false}
        accessibilityLabel={spoken}
        onPress={onPress}
        {...useTimerFocus(TIMER_SECTION_FOCUS_ID)}
    >
        <YStack gap="$3" paddingVertical="$4" paddingHorizontal={side}>
            <GrabBar fill="lineControl" />
            <XStack flexWrap="wrap" alignItems="baseline" columnGap="$3">
                <Text typeRole="timerFigure" color="$ink">
                    {time}
                </Text>
                {pausedWord === undefined ? null : (
                    <Text typeRole="body" color="$inkMuted">
                        {pausedWord}
                    </Text>
                )}
                {name === undefined ? null : (
                    <YStack flexShrink={1} flexBasis={nameOwnRow ? '100%' : 'auto'}>
                        <Text typeRole={nameRole} color="$ink">
                            {name}
                        </Text>
                    </YStack>
                )}
                <YStack marginStart="auto">{children}</YStack>
            </XStack>
            <TimerLine fraction={fraction} fill={pausedWord === undefined ? 'progressFill' : 'lineControl'} />
        </YStack>
    </PressScale>
);
