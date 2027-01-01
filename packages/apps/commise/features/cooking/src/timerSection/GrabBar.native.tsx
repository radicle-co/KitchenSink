import type { FC } from 'react';
import { YStack } from 'tamagui';

import { hasAsideColumn, isSideways } from '../room/cookingRoom.js';
import { useCookingRoom } from '../room/useCookingRoom.js';
import type { GrabBarProps } from './sectionProps.js';

/** A sideways row's grab bar stands 16 above the bar and takes no height. */
const OUT_OF_FLOW = { position: 'absolute', top: -16 } as const;

const FILL = { lineControl: '$lineControl', onRinging: '$onRinging' } as const;

/**
 * The 36 by 4 bar that says the section can be pulled. The desktop layout has none.
 *
 * @componentKind render
 */
export const GrabBar: FC<GrabBarProps> = ({ fill }) => {
    const room = useCookingRoom();

    return hasAsideColumn(room) ? null : (
        <YStack
            testID="grab-bar"
            aria-hidden
            alignSelf="center"
            width={36}
            height={4}
            borderRadius={2}
            backgroundColor={FILL[fill]}
            {...(isSideways(room) ? OUT_OF_FLOW : {})}
        />
    );
};
