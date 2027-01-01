/**
 * @module page/DockOpenSection (native) — the place of the open section beside the buttons.
 */
import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { DockOpenSectionProps } from './dockProps.js';

/**
 * The open section's place beside the buttons: as wide as the page says, and no higher than the dock.
 *
 * @componentKind render
 */
export const DockOpenSection: FC<DockOpenSectionProps> = ({ width, children }) => (
    <YStack testID="cooking-open-section" width={width} flexShrink={1} minHeight={0} minWidth={0}>
        {children}
    </YStack>
);
