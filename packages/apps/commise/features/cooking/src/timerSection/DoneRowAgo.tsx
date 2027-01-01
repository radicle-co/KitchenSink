/**
 * @module DoneRowAgo — "Done 2 min ago", after the cook's words on the narrowest page.
 */
import type { FC } from 'react';

import type { TimerWordsProps } from './sectionProps.js';

/**
 * "Done 2 min ago", after the words.
 *
 * @componentKind render
 */
export const DoneRowAgo: FC<{ readonly line: TimerWordsProps['words'] }> = ({ line }) => (
    <span className="break-words text-meta">{line}</span>
);
