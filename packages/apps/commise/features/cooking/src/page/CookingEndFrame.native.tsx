/**
 * @module page/CookingEndFrame — the region and the pads of the end page's words (native): Done's and a notice's.
 *
 * @pattern Template — a padded region around the host's children
 */
import type { FC, ReactNode } from 'react';
import { YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { frameEdges } from './pageLayout.js';

/**
 * The end page's words.
 *
 * @componentKind orchestration
 */
export const CookingEndFrame: FC<{ readonly label: string; readonly children: ReactNode }> = ({ label, children }) => (
    <YStack
        role="region"
        aria-label={label}
        collapsable={false}
        gap="$3"
        paddingHorizontal={frameEdges(useCookingRoom()).header.side}
        paddingBottom="$5"
    >
        {children}
    </YStack>
);
