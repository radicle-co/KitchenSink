/**
 * @module page/NowStep (native) — the current step: its number in the margin where the room has one, then the words its
 * parent nests.
 */
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { XStack, YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { pageLayout } from './pageLayout.js';
import type { NowStepProps } from './pageProps.js';

/**
 * The current step.
 *
 * @componentKind orchestration
 */
export const NowStep: FC<NowStepProps> = ({ label, number, children }) => {
    const { showsStepNumber } = pageLayout(useCookingRoom());

    return (
        <YStack
            role="region"
            aria-label={label}
            collapsable={false}
            gap="$2"
            paddingEnd="$4"
            paddingStart={showsStepNumber ? '$7' : '$4'}
        >
            {showsStepNumber ? (
                <XStack aria-hidden position="absolute" top={0} start="$4">
                    <Text typeRole="stepText" color="$actionText">
                        {number}
                    </Text>
                </XStack>
            ) : null}
            {children}
        </YStack>
    );
};
