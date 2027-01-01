/**
 * @module cardStrip/CardStripItem — one card of the native `CardStrip`.
 *
 * @pattern Compound Component — a card nests in the list as a plain child
 */
import { useContext, type FC } from 'react';
import { YStack } from 'tamagui';

import { useCardWidth } from './cardStripContext.js';
import { GridContext } from './gridContext.js';
import type { CardStripItemProps } from './props.js';

/**
 * One card of the strip.
 *
 * @componentKind render
 */
export const CardStripItem: FC<CardStripItemProps> = ({ children }) => {
    const grid = useContext(GridContext);
    const cardWidth = useCardWidth();

    return grid === undefined ? (
        <YStack role="listitem" collapsable={false} width={cardWidth} flexGrow={1}>
            {children}
        </YStack>
    ) : (
        // Half the gap on each side, so a column is a plain percentage of whatever width the grid has.
        <YStack role="listitem" collapsable={false} width={grid.column} paddingHorizontal={grid.gap / 2}>
            {children}
        </YStack>
    );
};
