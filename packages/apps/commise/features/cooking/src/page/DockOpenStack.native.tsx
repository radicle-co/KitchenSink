/**
 * @module page/DockOpenStack (native) — the heading and the buttons under the open section.
 *
 * @pattern Policy — the page's layout rule places the parts
 */
import type { FC } from 'react';
import { XStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import type { CookingDockFootProps } from './dockProps.js';
import { frameEdges } from './pageLayout.js';

/**
 * On a narrow sideways page: the heading and the buttons in one row under the open section.
 *
 * @componentKind orchestration
 */
export const DockOpenStack: FC<CookingDockFootProps> = ({ top, children }) => {
    const { side, bottom, gap } = frameEdges(useCookingRoom()).dock;

    return (
        <XStack alignItems="center" gap={gap} paddingTop={top} paddingHorizontal={side} paddingBottom={bottom}>
            {children}
        </XStack>
    );
};
