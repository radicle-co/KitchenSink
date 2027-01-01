/**
 * @module page/CookingReading (native) — the step's column and its scroller.
 *
 * @pattern Template — a scrolling column around the host's children
 */
import { FadingScroller } from '@commise/ui/fading-scroller';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { stepColumnWidth, stepSpaceAbove } from './pageLayout.js';
import type { CookingScrollProps } from './pageProps.js';

/**
 * The reading area.
 *
 * @componentKind orchestration
 */
export const CookingReading: FC<CookingScrollProps> = ({ label, children }) => {
    const room = useCookingRoom();
    const width = stepColumnWidth(room);

    return (
        <YStack testID="cooking-step-column" minHeight={0} {...(width === undefined ? { flex: 1 } : { width })}>
            <FadingScroller label={label}>
                <YStack flexGrow={1} paddingTop={stepSpaceAbove(room)}>
                    {children}
                </YStack>
            </FadingScroller>
        </YStack>
    );
};
