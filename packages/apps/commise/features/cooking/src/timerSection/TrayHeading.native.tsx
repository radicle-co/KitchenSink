import { Button } from '@commise/ui/button';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { View } from 'react-native';
import { XStack } from 'tamagui';

import type { TrayHeadingProps } from './sectionProps.js';
import { TIMER_TRAY_HEADING_FOCUS_ID } from './timerFocusIds.js';
import { useTimerFocus } from './useTimerFocus.native.js';

/**
 * The row of the open section's heading and Close.
 *
 * @pattern Composite — nests the heading and the Close button
 * @componentKind orchestration
 */
export const TrayHeading: FC<TrayHeadingProps> = ({ heading, close, closeBleed }) => {
    const { ref, ...focus } = useTimerFocus(TIMER_TRAY_HEADING_FOCUS_ID);

    return (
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
    );
};
