/**
 * @module BarPaused — "paused" in the closed bar.
 */
import type { FC } from 'react';

import type { TimerWordsProps } from './sectionProps.js';

/**
 * "paused".
 *
 * @componentKind render
 */
export const BarPaused: FC<TimerWordsProps> = ({ words }) => (
    <span className="text-body-strong text-ink-soft">{words}</span>
);
