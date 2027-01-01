/**
 * @module DoneRowWords — what stands under a done row's name and buttons: the cook's words, and on the narrowest page the
 * "Done … ago" line after them.
 */
import type { FC } from 'react';

import type { DoneRowWordsProps, TimerWordsProps } from './sectionProps.js';

const INSET = { 0: 'ps-0', 60: 'ps-[60px]' } as const;

/**
 * The words' own row, starting where `doneWordsInsetOf` says.
 *
 * @componentKind render
 */
export const DoneRowWords: FC<DoneRowWordsProps> = ({ inset, children }) => (
    <div className={`flex basis-full flex-col gap-[4px] ${INSET[inset]}`}>{children}</div>
);

/**
 * "Done 2 min ago", after the words.
 *
 * @componentKind render
 */
export const DoneRowAgo: FC<{ readonly line: TimerWordsProps['words'] }> = ({ line }) => (
    <span className="break-words text-meta">{line}</span>
);
