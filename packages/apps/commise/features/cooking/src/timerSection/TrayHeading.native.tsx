import { Button } from '@commise/ui/button';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { View } from 'react-native';
import { XStack, YStack } from 'tamagui';

import { GrabBar } from './GrabBar.native.js';
import type { TrayHeadingProps } from './sectionProps.js';
import { TIMER_TRAY_HEADING_FOCUS_ID } from './timerFocusIds.js';
import { useTimerFocus } from './useTimerFocus.native.js';
import { useTrayPull } from './useTrayPull.native.js';

/**
 * The heading of the open section, which can be pulled down to close it.
 *
 * @componentKind orchestration
 */
export const TrayHeading: FC<TrayHeadingProps> = ({ heading, close, closeBleed, side }) => {
    const { ref, ...focus } = useTimerFocus(TIMER_TRAY_HEADING_FOCUS_ID);

    return (
        <View {...useTrayPull('down', close.onPress)}>
            <YStack paddingHorizontal={side} paddingTop="$2">
                <GrabBar fill="lineControl" />
                <XStack alignItems="center" justifyContent="space-between" gap="$3" minHeight={48}>
                    <View ref={ref} accessible accessibilityRole="header" {...focus}>
                        <Text typeRole="cardTitle" color="$inkSoft">
                            {heading}
                        </Text>
                    </View>
                    {/* The word ends on the section's edge, so the button's own pad hangs outside it (D201). */}
                    <XStack marginEnd={-12} marginVertical={-closeBleed}>
                        <Button variant="ghost" size="mdSnug" onPress={close.onPress}>
                            {close.label}
                        </Button>
                    </XStack>
                </XStack>
            </YStack>
        </View>
    );
};
