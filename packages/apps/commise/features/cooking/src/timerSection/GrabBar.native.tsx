import type { FC } from 'react';
import { YStack } from 'tamagui';

import { hasAsideColumn, isSideways } from '../room/cookingRoom.js';
import { useCookingRoom } from '../room/useCookingRoom.js';
import type { GrabBarProps } from './sectionProps.js';

/** The grab bar of a one-row dock stands 16 above the bar and takes no height. */
const OUT_OF_FLOW = { position: 'absolute', top: -16 } as const;

const FILL = { lineControl: '$lineControl', onRinging: '$onRinging' } as const;

/**
 * The 36 by 4 bar that says the section can be pulled.
 *
 * @pattern Policy — the room decides whether the bar stands out of the flow
 * @componentKind orchestration
 */
export const GrabBar: FC<GrabBarProps> = ({ fill }) => {
    const room = useCookingRoom();

    return (
        <YStack
            testID="grab-bar"
            aria-hidden
            alignSelf="center"
            width={36}
            height={4}
            borderRadius={2}
            backgroundColor={FILL[fill]}
            {...(isSideways(room) || hasAsideColumn(room) ? OUT_OF_FLOW : {})}
        />
    );
};
