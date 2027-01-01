/**
 * @module page/CookingDockSingle (native) — the place of the dock's one button: where the pair stands on a desktop, so
 * the main button never changes its side (D206). Everywhere else it takes the whole width.
 *
 * @pattern Template — the pair's place around the host's button
 */
import type { FC, ReactNode } from 'react';
import { XStack, YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { dockPairRoom } from './dockFit.js';
import { pageLayout } from './pageLayout.js';

/**
 * The one button's place.
 *
 * @componentKind orchestration
 */
export const CookingDockSingle: FC<{ readonly children: ReactNode }> = ({ children }) => {
    const room = useCookingRoom();

    return (
        <XStack {...(pageLayout(room).hasAside ? { width: dockPairRoom(room), marginStart: 'auto' } : { flexGrow: 1 })}>
            <YStack flexGrow={1}>{children}</YStack>
        </XStack>
    );
};
