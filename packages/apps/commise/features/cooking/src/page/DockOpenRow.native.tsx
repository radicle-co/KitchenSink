/**
 * @module page/DockOpenRow (native) — the open section beside the buttons.
 *
 * @pattern Policy — the page's layout rule places the parts
 */
import type { FC } from 'react';
import { XStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import type { DockPartProps } from './dockProps.js';
import { frameEdges } from './pageLayout.js';

/**
 * The open section beside the buttons: the section's place stretches, and the buttons stand at the bottom.
 *
 * @componentKind orchestration
 */
export const DockOpenRow: FC<DockPartProps> = ({ children }) => {
    const { side, gap } = frameEdges(useCookingRoom()).dock;

    return (
        <XStack testID="cooking-open-row" alignItems="stretch" flexShrink={1} minHeight={0} gap={gap} paddingEnd={side}>
            {children}
        </XStack>
    );
};
