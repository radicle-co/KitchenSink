import { BUTTON_GLYPH_SIZE, snugButtonHeight } from '@commise/ui/button';
import { ScrollerControl } from '@commise/ui/fading-scroller';
import { Icon } from '@commise/ui/icon';
import { Text, useTextScale } from '@commise/ui/text';
import type { FC } from 'react';
import { View } from 'react-native';
import { XStack } from 'tamagui';

import type { StartedLineProps } from './sectionProps.js';
import { TIMER_STARTED_FOCUS_ID } from './timerFocusIds.js';
import { useTimerFocus } from './useTimerFocus.native.js';

/**
 * What stands where Start stood: its place, size and line, so that nothing moves. It takes the focus Start had.
 *
 * @pattern Composite — nests the clock and the words where Start stood
 * @componentKind orchestration
 */
export const StartedLine: FC<StartedLineProps> = ({ words, spoken, icon }) => {
    const { ref, ...focus } = useTimerFocus(TIMER_STARTED_FOCUS_ID);
    const scale = useTextScale();

    return (
        <ScrollerControl>
            <View ref={ref} accessible aria-label={spoken} {...focus}>
                <XStack
                    width="100%"
                    maxWidth={360}
                    minHeight={snugButtonHeight(scale)}
                    alignItems="center"
                    justifyContent="center"
                    gap="$2"
                >
                    {icon === undefined ? null : (
                        <Icon
                            name={icon}
                            size={BUTTON_GLYPH_SIZE}
                            tone="onActionSoft"
                            scaleWith={{ role: 'cardTitle' }}
                        />
                    )}
                    <Text typeRole="cardTitle" color="$onActionSoft">
                        {words}
                    </Text>
                </XStack>
            </View>
        </ScrollerControl>
    );
};
