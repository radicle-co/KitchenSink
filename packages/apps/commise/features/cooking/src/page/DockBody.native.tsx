/**
 * @module page/DockBody (native) — the section and the buttons as the page arranges them.
 *
 * @pattern Policy — the page's layout rule places the parts
 */
import type { FC } from 'react';
import { YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import type { DockPartProps } from './dockProps.js';
import { frameEdges, pageLayout } from './pageLayout.js';

/**
 * The section and the buttons as the page arranges them: one over the other upright, one row where the dock is one.
 *
 * @pattern Policy — `pageLayout` says whether the dock is one row
 * @componentKind orchestration
 */
export const DockBody: FC<DockPartProps> = ({ children }) => {
    const room = useCookingRoom();
    const oneRow = pageLayout(room).dockIsOneRow;
    const { top, side, bottom, gap } = frameEdges(room).dock;

    // One element type both ways, so a turn of the phone keeps what stands in it.
    return (
        <YStack
            testID="cooking-dock-pads"
            flexDirection={oneRow ? 'row' : 'column'}
            alignItems={oneRow ? 'center' : 'stretch'}
            flexShrink={1}
            minHeight={0}
            {...(oneRow ? { paddingTop: top, paddingHorizontal: side, paddingBottom: bottom, gap } : {})}
        >
            {children}
        </YStack>
    );
};
