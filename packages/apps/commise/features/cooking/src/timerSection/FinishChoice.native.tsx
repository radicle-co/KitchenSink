import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { View } from 'react-native';
import { YStack } from 'tamagui';

import type { FinishChoiceProps } from './sectionProps.js';
import { TIMER_FINISH_FOCUS_ID } from './timerFocusIds.js';
import { useTimerFocus } from './useTimerFocus.native.js';

/**
 * What Finish asks while timers of this recipe are not stopped: the words over the buttons.
 *
 * @componentKind render
 */
export const FinishChoice: FC<FinishChoiceProps> = ({ words, children }) => {
    const { ref, ...focus } = useTimerFocus(TIMER_FINISH_FOCUS_ID);

    return (
        <YStack testID="finish-question" gap="$2">
            <View ref={ref} accessible accessibilityRole="header" {...focus}>
                <Text typeRole="bodyStrong" color="$ink">
                    {words}
                </Text>
            </View>
            {children}
        </YStack>
    );
};
