import { gapFor } from '@commise/ui/gap';
import { PressScale } from '@commise/ui/press-scale';
import { Surface } from '@commise/ui/surface-tone';
import { Text, useTextScale } from '@commise/ui/text';
import { snugButtonHeight } from '@commise/ui/button';
import { typeRole } from '@commise/ui/typography';
import type { FC } from 'react';
import { XStack, YStack } from 'tamagui';

import { GrabBar } from './GrabBar.native.js';
import { RingingBell } from './RingingBell.native.js';
import type { DoneBarProps } from './sectionProps.js';
import { TIMER_SECTION_FOCUS_ID } from './timerFocusIds.js';
import { useTimerFocus } from './useTimerFocus.native.js';

/** The gap and the line under the running bar's row. */
const UNDER_ROW_PX = 12 + 5;

/**
 * The closed section of a timer that is done or ringing: one button on the amber, with the bell at the far left.
 *
 * @pattern Composite — nests the grab bar and the bell in one control on the amber
 * @componentKind orchestration
 */
export const DoneBar: FC<DoneBarProps> = ({ name, nameRole, doneWord, lines, children, spoken, onPress, edges }) => {
    const scale = useTextScale();

    return (
        // A one-row dock is amber itself: no corner, and the grab bar above the bar must not be cut.
        <YStack
            testID="bar-amber"
            collapsable={false}
            borderTopLeftRadius={edges.corner === 0 ? '$0' : '$xl'}
            borderTopRightRadius={edges.corner === 0 ? '$0' : '$xl'}
            overflow={edges.corner === 0 ? 'visible' : 'hidden'}
        >
            <Surface tone="ringing">
                <PressScale
                    width="fill"
                    expanded={false}
                    accessibilityLabel={spoken}
                    onPress={onPress}
                    {...useTimerFocus(TIMER_SECTION_FOCUS_ID)}
                >
                    <YStack
                        testID="bar-body"
                        gap="$3"
                        paddingTop={edges.above}
                        paddingBottom={edges.under}
                        paddingHorizontal={edges.side}
                    >
                        <GrabBar fill="onRinging" />
                        {/* As high as the running bar's row, gap and line, so nothing moves when a timer rings. */}
                        <XStack
                            testID="bar-row"
                            alignItems="center"
                            gap="$3"
                            minHeight={snugButtonHeight(scale, 'mdSnug') + UNDER_ROW_PX}
                        >
                            <RingingBell />
                            <YStack flex={1}>
                                <XStack
                                    testID="bar-head"
                                    flexWrap="wrap"
                                    alignItems="baseline"
                                    columnGap={gapFor('between', typeRole.timerFigure.lineHeight * scale) / 2}
                                >
                                    <Text typeRole={nameRole} color="$onRinging">
                                        {name}
                                    </Text>
                                    {doneWord === undefined ? null : (
                                        <Text typeRole="bodyStrong" color="$onRinging">
                                            {doneWord}
                                        </Text>
                                    )}
                                    {children}
                                </XStack>
                                {lines.map((line) => (
                                    <Text key={line} typeRole="bodyStrong" color="$onRinging">
                                        {line}
                                    </Text>
                                ))}
                            </YStack>
                        </XStack>
                    </YStack>
                </PressScale>
            </Surface>
        </YStack>
    );
};
