/**
 * @module page/CookingDockFoot (native) — the place of the buttons in the dock.
 *
 * @pattern Policy — the page's layout rule places the parts
 */
import type { FC } from 'react';
import { YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import type { CookingDockFootProps } from './dockProps.js';
import { frameEdges, pageLayout, SIDEWAYS_DOCK_PX } from './pageLayout.js';

/**
 * The place of the buttons in `DockBody`: upright with the dock's pads. In a one-row dock it holds the buttons' place,
 * also for the question, whose long words would take the timer section's place.
 *
 * @pattern Policy — `pageLayout` says whether the dock is one row
 * @componentKind orchestration
 */
export const CookingDockFoot: FC<CookingDockFootProps> = ({ top, children }) => {
    const room = useCookingRoom();
    const edges = frameEdges(room).dock;

    const { dockIsOneRow, hasAside } = pageLayout(room);

    return dockIsOneRow ? (
        // No stated width: it takes what the section leaves, and all of the row where no section stands.
        <YStack flexGrow={1} flexBasis={0} minWidth={hasAside ? 0 : SIDEWAYS_DOCK_PX}>
            {children}
        </YStack>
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
