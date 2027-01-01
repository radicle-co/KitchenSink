/**
 * @module page/NowStep (native) — the current step: its number in the margin where the room has one, then the words its
 * parent nests.
 *
 * @pattern Policy — `pageLayout` gives the margin of a recipe by its step count
 */
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { XStack, YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { pageEdges, pageLayout } from './pageLayout.js';
import type { NowStepProps } from './pageProps.js';

/**
 * The current step.
 *
 * @componentKind orchestration
 */
export const NowStep: FC<NowStepProps> = ({ label, number, stepCount, children }) => {
    const room = useCookingRoom();
    const {
        now: { start, end },
        number: numberStart,
        column,
    } = pageEdges(room, stepCount);
    const numbered = number !== undefined && pageLayout(room, stepCount).showsStepNumber;

    return (
        <YStack
            role="region"
            aria-label={label}
            collapsable={false}
            gap="$2"
            paddingStart={start}
            paddingEnd={end}
            width={column}
            alignSelf={column === undefined ? undefined : 'center'}
        >
            {numbered ? (
                <XStack aria-hidden position="absolute" top={0} start={numberStart}>
                    <Text typeRole="stepText" color="$actionText">
                        {number}
                    </Text>
                </XStack>
            ) : null}
            {children}
        </YStack>
    );
};
