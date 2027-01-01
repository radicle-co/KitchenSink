/**
 * @module cardStrip/CardStripWide — the closing tile of the native `CardStrip`.
 *
 * @pattern Compound Component — the tile nests in the list as a plain child
 */
import { useContext, type FC } from 'react';
import { YStack } from 'tamagui';

import { useCardWidth } from './cardStripContext.js';
import { GridContext } from './gridContext.js';
import type { CardStripItemProps } from './props.js';

/**
 * The closing tile: a card in the strip, a whole row under the grid.
 *
 * @componentKind render
 */
export const CardStripWide: FC<CardStripItemProps> = ({ children }) => {
    const grid = useContext(GridContext);
    const cardWidth = useCardWidth();

    return (
        <YStack
            role="listitem"
            collapsable={false}
            width={grid === undefined ? cardWidth : '100%'}
            flexGrow={grid === undefined ? 1 : 0}
            paddingHorizontal={grid === undefined ? 0 : grid.gap / 2}
        >
            {children}
        </YStack>
    );
};
