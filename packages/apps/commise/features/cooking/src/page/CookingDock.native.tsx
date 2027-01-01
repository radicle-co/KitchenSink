/**
 * @module page/CookingDock (native) — the foot of a cooking page that has no timer section: the loading page and the
 * message pages. The buttons, which its parent nests, on the dock's surface with the page's pads.
 *
 * @pattern Policy — `pageLayout` says whether the dock is one row
 */
import type { FC } from 'react';
import { XStack, YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { DockSurface } from './DockSurface.native.js';
import type { CookingDockProps } from './dockProps.js';
import { frameEdges, pageLayout } from './pageLayout.js';

/**
 * The dock.
 *
 * @componentKind orchestration
 */
export const CookingDock: FC<Omit<CookingDockProps, 'maxHeight'>> = ({ children, ...surface }) => {
    const room = useCookingRoom();
    const oneRow = pageLayout(room).dockIsOneRow;
    const { top, side, bottom, gap } = frameEdges(room).dock;
    const Box = oneRow ? XStack : YStack;

    return (
        <DockSurface {...surface}>
            <Box
                testID="cooking-dock-pads"
                paddingTop={top}
                paddingHorizontal={side}
                paddingBottom={bottom}
                gap={gap}
                alignItems={oneRow ? 'center' : 'stretch'}
            >
                {children}
            </Box>
        </DockSurface>
    );
};
