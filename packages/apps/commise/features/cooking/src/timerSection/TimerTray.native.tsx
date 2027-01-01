import { useBackIntercept } from '@commise/ui/back-intercept';
import { Button } from '@commise/ui/button';
import { FadingScroller, ScrollerArea } from '@commise/ui/fading-scroller';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { View } from 'react-native';
import { XStack, YStack } from 'tamagui';

import { GrabBar } from './GrabBar.native.js';
import type { TimerTrayProps } from './sectionProps.js';
import { TIMER_TRAY_HEADING_FOCUS_ID } from './timerFocusIds.js';
import { useTimerFocus } from './useTimerFocus.native.js';
import { useTrayPull } from './useTrayPull.native.js';

/**
 * The open section: its heading, which can be pulled down to close it, and the rows, which scroll.
 *
 * @componentKind orchestration
 */
export const TimerTray: FC<TimerTrayProps> = ({ heading, close, maxHeight, children }) => {
    // The open tray takes Back itself: the leave handler above the screen can register later and win (KTD14).
    useBackIntercept(() => {
        close.onPress();

        return true;
    });

    const { ref, ...focus } = useTimerFocus(TIMER_TRAY_HEADING_FOCUS_ID);

    return (
        <YStack testID="timer-tray" minHeight={0} maxHeight={maxHeight} gap="$2" paddingTop="$3">
            <View {...useTrayPull('down', close.onPress)}>
                <YStack gap="$3" paddingHorizontal="$4">
                    <GrabBar fill="lineControl" />
                    <XStack alignItems="center" justifyContent="space-between" gap="$3">
                        <View ref={ref} accessible accessibilityRole="header" {...focus}>
                            <Text typeRole="cardTitle" color="$ink">
                                {heading}
                            </Text>
                        </View>
                        <Button variant="soft" size="mdSnug" onPress={close.onPress}>
                            {close.label}
                        </Button>
                    </XStack>
                </YStack>
            </View>
            <FadingScroller label={heading}>
                <ScrollerArea ground="paperRaised">
                    <YStack gap="$3" paddingHorizontal="$4" paddingBottom="$2">
                        {children}
                    </YStack>
                </ScrollerArea>
            </FadingScroller>
        </YStack>
    );
};
