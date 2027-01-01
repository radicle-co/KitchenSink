/**
 * @module page/DockOpenFoot (native) — the buttons beside the open section.
 *
 * @pattern Policy — the page's layout rule places the parts
 */
import type { FC } from 'react';
import { YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import type { DockPartProps } from './dockProps.js';
import { frameEdges } from './pageLayout.js';

/**
 * The buttons beside the open section, at the bottom of the dock.
 *
 * @componentKind orchestration
 */
export const DockOpenFoot: FC<DockPartProps> = ({ children }) => {
    const { bottom } = frameEdges(useCookingRoom()).dock;

    return (
        <YStack testID="cooking-open-foot" alignSelf="flex-end" flex={1} minWidth={0} paddingBottom={bottom}>
            {children}
        </YStack>
    );
};
