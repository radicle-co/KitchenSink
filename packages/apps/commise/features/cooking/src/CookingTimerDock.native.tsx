/**
 * @module CookingTimerDock — the native timer dock: the frame that holds one row for each timer of this recipe, pinned
 *     in the foot.
 *
 * Presentational: props → JSX.
 */
import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { CookingTimerDockProps } from './CookingTimerDock.js';

/**
 * The native timer dock.
 *
 * @componentKind render
 */
export const CookingTimerDock: FC<CookingTimerDockProps> = ({ children }) => (
    <YStack testID="cooking-timer-dock" gap="$2" paddingHorizontal="$4">
        {children}
    </YStack>
);
