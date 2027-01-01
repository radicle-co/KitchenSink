import { PressScale } from '@commise/ui/press-scale';
import { Surface } from '@commise/ui/surface-tone';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { XStack, YStack } from 'tamagui';

import { GrabBar } from './GrabBar.native.js';
import { RingingBell } from './RingingBell.native.js';
import type { DoneBarProps } from './sectionProps.js';
import { TIMER_SECTION_FOCUS_ID } from './timerFocusIds.js';
import { useTimerFocus } from './useTimerFocus.native.js';

/**
 * The closed section of a timer that is done or ringing: one button on the amber, with the bell at the far left.
 *
 * @componentKind render
 */
export const DoneBar: FC<DoneBarProps> = ({ name, doneWord, lines, children, spoken, onPress, side }) => (
    <Surface tone="ringing">
        <PressScale
            width="fill"
            expanded={false}
            accessibilityLabel={spoken}
            onPress={onPress}
            {...useTimerFocus(TIMER_SECTION_FOCUS_ID)}
        >
            <YStack gap="$3" paddingVertical="$4" paddingHorizontal={side}>
                <GrabBar fill="onRinging" />
                <XStack alignItems="center" gap="$3">
                    <RingingBell />
                    <YStack flex={1}>
                        <XStack flexWrap="wrap" alignItems="baseline" columnGap="$2">
                            <Text typeRole="timerFigure" color="$onRinging">
                                {name}
                            </Text>
                            {doneWord === undefined ? null : (
                                <Text typeRole="cardTitle" color="$onRinging">
                                    {doneWord}
                                </Text>
                            )}
                            <YStack marginStart="auto">{children}</YStack>
                        </XStack>
                        {lines.map((line) => (
                            <Text key={line} typeRole="body" color="$onRinging">
                                {line}
                            </Text>
                        ))}
                    </YStack>
                </XStack>
            </YStack>
        </PressScale>
    </Surface>
);
