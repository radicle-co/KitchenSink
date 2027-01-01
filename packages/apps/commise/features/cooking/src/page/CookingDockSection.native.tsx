import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { CookingDockSectionProps } from './dockProps.js';

/**
 * The place of the timer section in the dock: its own column where it stands beside the buttons.
 *
 * @componentKind render
 */
export const CookingDockSection: FC<CookingDockSectionProps> = ({ fill, children }) => (
    <YStack flex={fill ? 1 : undefined} flexShrink={1} minHeight={0} minWidth={0}>
        {children}
    </YStack>
);
