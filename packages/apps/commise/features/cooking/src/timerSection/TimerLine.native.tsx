import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { TimerLineProps } from './sectionProps.js';

const FILL = { progressFill: '$progressFill', lineControl: '$lineControl', ringing: '$ringing' } as const;

/**
 * The line that shrinks as a timer runs. It is decoration: the time is said by the control that holds it.
 *
 * @componentKind render
 */
export const TimerLine: FC<TimerLineProps> = ({ fraction, fill }) => (
    <YStack aria-hidden width="100%" height={5} borderRadius={3} overflow="hidden" backgroundColor="$progressTrack">
        <YStack
            height={5}
            borderRadius={3}
            width={`${String(fraction * 100)}%` as const}
            backgroundColor={FILL[fill]}
        />
    </YStack>
);
