/**
 * @module page/CookingDockSection (native) — the place of the timer section in the dock.
 */
import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { DockPartProps } from './dockProps.js';

/**
 * The place of the timer section in the dock.
 *
 * @componentKind render
 */
export const CookingDockSection: FC<DockPartProps> = ({ children }) => (
    <YStack flexShrink={1} minHeight={0} minWidth={0}>
        {children}
    </YStack>
);
