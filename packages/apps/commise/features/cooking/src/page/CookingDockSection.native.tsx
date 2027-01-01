/**
 * @module page/CookingDockSection (native) — the place of the timer section in the dock.
 *
 * @pattern Policy — `pageLayout` says whether the dock is one row, and so how wide the section stands
 */
import type { FC } from 'react';
import { YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import type { DockPartProps } from './dockProps.js';
import { COLUMN_PX, pageLayout } from './pageLayout.js';

/**
 * The place of the timer section in the dock. Beside the buttons it states its width, since the pair grows.
 *
 * @componentKind orchestration
 */
export const CookingDockSection: FC<DockPartProps> = ({ children }) => {
    const { dockIsOneRow, hasAside } = pageLayout(useCookingRoom());
    const beside = hasAside ? COLUMN_PX : '100%';

    return (
        <YStack width={dockIsOneRow ? beside : undefined} flexShrink={1} minHeight={0} minWidth={0}>
            {children}
        </YStack>
    );
};
