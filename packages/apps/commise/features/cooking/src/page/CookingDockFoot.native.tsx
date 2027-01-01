/**
 * @module page/CookingDockFoot (native) — the place of the buttons in the dock.
 *
 * @pattern Policy — the page's layout rule places the parts
 */
import type { FC } from 'react';
import { YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import type { CookingDockFootProps } from './dockProps.js';
import { frameEdges, pageLayout } from './pageLayout.js';

/**
 * The place of the buttons in `DockBody`: upright with the dock's pads; in a one-row dock it is no box at all.
 *
 * @pattern Policy — `pageLayout` says whether the dock is one row
 * @componentKind orchestration
 */
export const CookingDockFoot: FC<CookingDockFootProps> = ({ top, children }) => {
    const room = useCookingRoom();
    const edges = frameEdges(room).dock;

    return pageLayout(room).dockIsOneRow ? (
        <>{children}</>
    ) : (
        <YStack
            testID="cooking-dock-foot"
            paddingTop={top ?? edges.top}
            paddingHorizontal={edges.side}
            paddingBottom={edges.bottom}
        >
            {children}
        </YStack>
    );
};
