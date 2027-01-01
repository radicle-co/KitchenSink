import type { FC } from 'react';
import { XStack, YStack } from 'tamagui';

import type { CookingDockFootProps } from './dockProps.js';

/**
 * What stands beside or under the timer section in a bare dock, with the pads the dock gave up.
 *
 * @componentKind render
 */
export const CookingDockFoot: FC<CookingDockFootProps> = ({ start, end, top, flow = 'column', children }) => {
    const Stack = flow === 'row' ? XStack : YStack;

    return (
        <Stack
            paddingStart={start}
            paddingEnd={end}
            paddingTop={top}
            paddingBottom={flow === 'row' ? 12 : 16}
            gap={flow === 'row' ? 32 : 0}
            alignItems={flow === 'row' ? 'center' : 'stretch'}
        >
            {children}
        </Stack>
    );
};
