/**
 * @module BarCountWords — the count at the end of a closed bar, in words.
 */
import type { FC } from 'react';

import type { BarCountWordsProps } from './sectionProps.js';

/** The class of each ink of the count. */
export const BAR_COUNT_INK = { inkMuted: 'text-ink-muted', onRinging: 'text-on-ringing' } as const;

/**
 * The count in words.
 *
 * @componentKind render
 */
export const BarCountWords: FC<BarCountWordsProps> = ({ text, ink }) => (
    <span className={`ms-auto shrink-0 text-caption font-semibold ${BAR_COUNT_INK[ink]}`}>{text}</span>
);
