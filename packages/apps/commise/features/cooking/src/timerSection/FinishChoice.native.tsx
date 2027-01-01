import { Button } from '@commise/ui/button';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { View } from 'react-native';
import { XStack, YStack } from 'tamagui';

import type { FinishChoiceProps } from './sectionProps.js';
import { TIMER_FINISH_FOCUS_ID } from './timerFocusIds.js';
import { useTimerFocus } from './useTimerFocus.native.js';

/**
 * What Finish asks while timers of this recipe are not stopped: the words, then Back, stop and keep.
 *
 * @componentKind render
 */
export const FinishChoice: FC<FinishChoiceProps> = ({ words, back, stop, keep }) => {
    const { ref, ...focus } = useTimerFocus(TIMER_FINISH_FOCUS_ID);

    return (
        <YStack testID="finish-question" gap="$2">
            <View ref={ref} accessible accessibilityRole="header" {...focus}>
                <Text typeRole="bodyStrong" color="$ink">
                    {words}
                </Text>
            </View>
            <XStack flexWrap="wrap" gap="$2">
                {/* It takes next to nothing of a shared row, and all of its own (D190). */}
                <YStack testID="finish-back" flexGrow={1}>
                    <Button variant="soft" size="lgSnug" onPress={back.onPress}>
                        {back.label}
                    </Button>
                </YStack>
                <XStack testID="finish-answers" flexGrow={999} flexWrap="wrap" justifyContent="flex-end" gap="$2">
                    <Button variant="soft" size="lgSnug" onPress={stop.onPress}>
                        {stop.label}
                    </Button>
                    <Button size="lgSnug" icon={null} onPress={keep.onPress}>
                        {keep.label}
                    </Button>
                </XStack>
            </XStack>
        </YStack>
    );
};
