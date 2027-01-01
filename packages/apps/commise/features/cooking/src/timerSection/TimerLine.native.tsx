import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { TimerLineProps } from './sectionProps.js';

/**
 * The line that shrinks as a timer runs. It is decoration: the time is said by the control that holds it.
 *
 * @componentKind render
 */
export const TimerLine: FC<TimerLineProps> = ({ fraction, fill }) => (
    <YStack aria-hidden width="100%" height={5} borderRadius="$full" overflow="hidden" backgroundColor="$progressTrack">
        <YStack
            height={5}
            borderRadius="$full"
            width={`${String(fraction * 100)}%` as const}
            backgroundColor={
                fill === 'ringing' ? '$ringing' : fill === 'progressFill' ? '$progressFill' : '$lineControl'
            }
        />
    </YStack>
);
