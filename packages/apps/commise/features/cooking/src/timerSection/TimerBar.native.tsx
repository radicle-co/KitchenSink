import { gapFor } from '@commise/ui/gap';
import { PressScale } from '@commise/ui/press-scale';
import { Text, useTextScale } from '@commise/ui/text';
import { snugButtonHeight } from '@commise/ui/button';
import { typeRole } from '@commise/ui/typography';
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
 * @pattern Composite — nests the grab bar and the shrinking line in one control
 * @componentKind orchestration
 */
export const TimerBar: FC<TimerBarProps> = ({ time, timeInk, fill, fraction, children, spoken, onPress, edges }) => {
    const scale = useTextScale();

    return (
        <PressScale
            width="fill"
            expanded={false}
            accessibilityLabel={spoken}
            onPress={onPress}
            {...useTimerFocus(TIMER_SECTION_FOCUS_ID)}
        >
            <YStack testID="bar-body" gap="$3" paddingTop={edges.above} paddingHorizontal={edges.side}>
                <GrabBar fill="lineControl" />
                <XStack
                    testID="bar-row"
                    flexWrap="wrap"
                    alignContent="center"
                    alignItems="baseline"
                    minHeight={snugButtonHeight(scale, 'mdSnug')}
                    columnGap={gapFor('between', typeRole.timerFigure.lineHeight * scale)}
                >
                    <Text typeRole="timerFigure" color={timeInk === 'ink' ? '$ink' : '$inkSoft'}>
                        {time}
                    </Text>
                    {children}
                </XStack>
                <TimerLine fraction={fraction} fill={fill} />
            </YStack>
        </PressScale>
    );
};
