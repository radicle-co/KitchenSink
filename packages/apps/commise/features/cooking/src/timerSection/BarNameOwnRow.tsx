/**
 * @module BarNameOwnRow — the name of the closed bar's timer on a row of its own.
 */
import type { FC } from 'react';

import { BAR_NAME_CLASS } from './BarName.js';
import type { BarNameProps } from './sectionProps.js';

/**
 * The name on a row of its own.
 *
 * @componentKind render
 */
export const BarNameOwnRow: FC<BarNameProps> = ({ name, nameRole }) => (
    <span className={`min-w-0 basis-full break-words text-ink ${BAR_NAME_CLASS[nameRole]}`}>{name}</span>
);
