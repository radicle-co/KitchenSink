/**
 * @module cardStrip/CardStripItem — one card of the web `CardStrip`.
 *
 * @pattern Compound Component — a card nests in the list as a plain child
 */
import type { FC } from 'react';

import { ITEM_CLASS } from './cardClass.js';
import type { CardStripItemProps } from './props.js';

/**
 * One card of the strip.
 *
 * @componentKind render
 */
export const CardStripItem: FC<CardStripItemProps> = ({ children }) => <li className={ITEM_CLASS}>{children}</li>;
