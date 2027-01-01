import type { FC } from 'react';
import { styled, YStack } from 'tamagui';

import type { TimerLineProps } from './sectionProps.js';

/** The filled part, one literal token for each fill. */
const Fill = styled(YStack, {
    name: 'TimerLineFill',
    height: 5,
    borderRadius: '$full',
    variants: {
        tone: {
            ringing: { backgroundColor: '$ringing' },
            progressFill: { backgroundColor: '$progressFill' },
            lineControl: { backgroundColor: '$lineControl' },
        },
    } as const,
});

/**
 * The line that shrinks as a timer runs. It is decoration: the time is said by the control that holds it.
 *
 * @componentKind render
 */
export const TimerLine: FC<TimerLineProps> = ({ fraction, fill }) => (
    <YStack aria-hidden width="100%" height={5} borderRadius="$full" overflow="hidden" backgroundColor="$progressTrack">
        <Fill width={`${String(fraction * 100)}%` as const} tone={fill} />
    </YStack>
);
