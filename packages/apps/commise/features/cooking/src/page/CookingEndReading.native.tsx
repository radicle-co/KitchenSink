/**
 * @module page/CookingEndReading (native) — the end page's column and its scroller. Nothing stands beside it, so its
 * line and ground take the whole width (D203).
 *
 * @pattern Template — a scrolling column around the host's children
 */
import { FadingScroller } from '@commise/ui/fading-scroller';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { stepSpaceAbove } from './pageLayout.js';
import type { CookingScrollProps } from './pageProps.js';

/**
 * The end page's reading area.
 *
 * @componentKind orchestration
 */
export const CookingEndReading: FC<CookingScrollProps> = ({ label, children }) => {
    const room = useCookingRoom();

    return (
        <YStack testID="cooking-end-column" flex={1} minHeight={0}>
            <FadingScroller label={label}>
                <YStack flexGrow={1} paddingTop={stepSpaceAbove(room)}>
                    {children}
                </YStack>
            </FadingScroller>
        </YStack>
    );
};
