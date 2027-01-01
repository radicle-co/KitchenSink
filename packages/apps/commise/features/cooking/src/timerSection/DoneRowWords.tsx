/**
 * @module DoneRowWords — the row of the cook's words under a done row's name and buttons.
 */
import type { FC } from 'react';

import type { DoneRowWordsProps } from './sectionProps.js';

const INSET = { 0: 'ps-0', 60: 'ps-[60px]' } as const;

/**
 * The words' own row, starting where `doneWordsInsetOf` says.
 *
 * @componentKind render
 */
export const DoneRowWords: FC<DoneRowWordsProps> = ({ inset, children }) => (
    <div className={`flex basis-full flex-col gap-[4px] ${INSET[inset]}`}>{children}</div>
);
