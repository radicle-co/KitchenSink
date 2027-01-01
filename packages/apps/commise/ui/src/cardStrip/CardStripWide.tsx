/**
 * @module cardStrip/CardStripWide — the closing tile of the web `CardStrip`.
 *
 * @pattern Compound Component — the tile nests in the list as a plain child
 */
import type { FC } from 'react';

import { ITEM_CLASS } from './cardClass.js';
import type { CardStripItemProps } from './props.js';

/**
 * The closing tile: a card in the strip, a whole row under the grid.
 *
 * @componentKind render
 */
export const CardStripWide: FC<CardStripItemProps> = ({ children }) => (
    <li className={`${ITEM_CLASS} @regular/main:col-span-full`}>{children}</li>
);
