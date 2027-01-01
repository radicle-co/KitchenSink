import { ScrollerArea } from '@commise/ui/fading-scroller';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { TrayRowFrameProps } from './sectionProps.js';

/**
 * The ground and the pads of one row. Each row is an area of the scroller of its own, so an amber row is not inside a
 * white one.
 *
 * @componentKind render
 */
export const TrayRowFrame: FC<TrayRowFrameProps> = ({ ground, above, side, children }) => (
    <ScrollerArea ground={ground}>
        <YStack testID="tray-row" paddingHorizontal={side} paddingTop={above} paddingBottom={12}>
            {children}
        </YStack>
    </ScrollerArea>
);
