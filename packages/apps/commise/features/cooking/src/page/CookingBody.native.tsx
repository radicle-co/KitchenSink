/**
 * @module page/CookingBody (native) — the row of the page: the step, and what stands beside it sideways or on a
 * desktop. Below that it is a column.
 */
import type { FC } from 'react';
import { YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { stepColumnWidth } from './pageLayout.js';
import type { CookingBodyProps } from './pageProps.js';

/**
 * The reading row.
 *
 * @componentKind render
 */
export const CookingBody: FC<CookingBodyProps> = ({ children }) => (
    <YStack flex={1} minHeight={0} flexDirection={stepColumnWidth(useCookingRoom()) === undefined ? 'column' : 'row'}>
        {children}
    </YStack>
);
