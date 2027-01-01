/**
 * @module CookingLoading — the cooking loading body on native: nothing for the
 * first 300 ms, so a quick read never flashes a skeleton; then three line-shaped blocks in `surfaceMuted` (28 tall, then
 * two at 24) that hold the step's space so nothing shifts when the recipe arrives, hidden from assistive tech; then, after
 * 1 s, the design system's LoadingNotice as well, which announces it politely. No shimmer, so reduced motion needs nothing
 * more.
 *
 * The timing lives in the screen (`loadingPhase`).
 */
import { LoadingNotice } from '@commise/ui/loading-notice';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { CookingLoadingProps } from './cookingViewProps.js';
import { pageEdges } from './page/pageLayout.js';
import { useCookingRoom } from './room/useCookingRoom.native.js';

const BLOCK_HEIGHTS = [28, 24, 24] as const;

/**
 * The native cooking loading body. It stands where the step will.
 *
 * @pattern Policy — `pageLayout` gives the pads the step will have
 *
 * @componentKind orchestration
 */
export const CookingLoading: FC<CookingLoadingProps> = ({ phase, label }) => {
    const { now, column } = pageEdges(useCookingRoom());

    return phase === 'blank' ? null : (
        <YStack
            gap="$4"
            paddingStart={now.start}
            paddingEnd={now.end}
            paddingVertical="$3"
            width={column}
            alignSelf={column === undefined ? undefined : 'center'}
        >
            <YStack testID="cooking-loading-skeleton" aria-hidden gap="$3">
                {BLOCK_HEIGHTS.map((height, index) => (
                    <YStack key={index} height={height} borderRadius="$sm" backgroundColor="$surfaceMuted" />
                ))}
            </YStack>
            {phase === 'label' ? <LoadingNotice label={label} /> : null}
        </YStack>
    );
};
