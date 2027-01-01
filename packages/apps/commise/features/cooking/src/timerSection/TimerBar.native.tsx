import { gapFor } from '@commise/ui/gap';
import { PressScale } from '@commise/ui/press-scale';
import { Text, useTextScale } from '@commise/ui/text';
import { typeRole } from '@commise/ui/typography';
import type { FC } from 'react';
import { XStack, YStack } from 'tamagui';

import { barRowHeight } from './barFit.js';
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
}) => {
    const scale = useTextScale();

    return (
        <PressScale
            width="fill"
            expanded={false}
            accessibilityLabel={spoken}
            onPress={onPress}
            {...useTimerFocus(TIMER_SECTION_FOCUS_ID)}
        >
            <YStack testID="bar-body" gap="$3" paddingTop="$2" paddingHorizontal={side}>
                <GrabBar fill="lineControl" />
                <XStack
                    testID="bar-row"
                    flexWrap="wrap"
                    alignContent="center"
                    alignItems="baseline"
                    minHeight={barRowHeight(scale)}
                    columnGap={gapFor('between', typeRole.timerFigure.lineHeight * scale)}
                >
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
};
