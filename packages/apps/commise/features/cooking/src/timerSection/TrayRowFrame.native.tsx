import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { TrayRowFrameProps } from './sectionProps.js';

/**
 * The pads of one row.
 *
 * @componentKind render
 */
export const TrayRowFrame: FC<TrayRowFrameProps> = ({ above, side, children }) => (
    <YStack testID="tray-row" paddingHorizontal={side} paddingTop={above} paddingBottom={12}>
        {children}
    </YStack>
);
