import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { TrayRowFrameProps } from './sectionProps.js';

/**
 * The pads of one row.
 *
 * @componentKind render
 */
export const TrayRowFrame: FC<TrayRowFrameProps> = ({ above, start, end, children }) => (
    <YStack testID="tray-row" paddingStart={start} paddingEnd={end} paddingTop={above} paddingBottom={12}>
        {children}
    </YStack>
);
