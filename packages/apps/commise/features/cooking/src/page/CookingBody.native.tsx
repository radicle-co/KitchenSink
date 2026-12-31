/**
 * @module page/CookingBody (native) — the row of the page: the step, and what stands beside it sideways or on a
 * desktop. Below that it is a column.
 */
import { Children, type FC } from 'react';
import { YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { pageLayout, RECIPE_COLUMN_PX, stepSpaceAbove } from './pageLayout.js';
import type { CookingBodyProps } from './pageProps.js';

/**
 * The reading row.
 *
 * @componentKind render
 */
export const CookingBody: FC<CookingBodyProps> = ({ children }) => {
    const room = useCookingRoom();
    const { comingBeside, hasAside } = pageLayout(room);
    const [step, ...beside] = Children.toArray(children);
    const width = hasAside ? RECIPE_COLUMN_PX : comingBeside ? '62%' : undefined;

    return (
        <YStack flex={1} minHeight={0} flexDirection={width === undefined ? 'column' : 'row'}>
            <YStack
                testID="cooking-step-column"
                minHeight={0}
                paddingTop={stepSpaceAbove(room)}
                {...(width === undefined ? { flex: 1 } : { width })}
            >
                {step}
            </YStack>
            {beside}
        </YStack>
    );
};
