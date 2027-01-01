import { useTextScale } from '@commise/ui/text';
import type { FC } from 'react';
import { useWindowDimensions } from 'react-native';
import { YStack } from 'tamagui';

import { hasAsideColumn } from '../room/cookingRoom.js';
import type { GrabBarProps } from './sectionProps.js';

const FILL = { lineControl: '$lineControl', onRinging: '$onRinging' } as const;

/**
 * The 36 by 4 bar that says the section can be pulled. The desktop layout has none.
 *
 * @componentKind render
 */
export const GrabBar: FC<GrabBarProps> = ({ fill }) => {
    const { width, height } = useWindowDimensions();
    const scale = useTextScale();

    return hasAsideColumn({ width, height, scale }) ? null : (
        <YStack
            testID="grab-bar"
            aria-hidden
            alignSelf="center"
            width={36}
            height={4}
            borderRadius={2}
            backgroundColor={FILL[fill]}
        />
    );
};
