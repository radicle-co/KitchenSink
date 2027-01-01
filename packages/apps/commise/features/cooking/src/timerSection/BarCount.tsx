/**
 * @module BarCount — the count at the end of a closed bar: the words, or a clock before the number where the words do
 * not fit.
 */
import { Icon } from '@commise/ui/icon';
import type { FC } from 'react';

import { BAR_CLOCK_PX } from './barFit.js';
import type { BarCountClockProps, BarCountWordsProps } from './sectionProps.js';

const INK = { inkMuted: 'text-ink-muted', onRinging: 'text-on-ringing' } as const;

/**
 * The count in words.
 *
 * @componentKind render
 */
export const BarCountWords: FC<BarCountWordsProps> = ({ text, ink }) => (
    <span className={`ms-auto shrink-0 text-caption font-semibold ${INK[ink]}`}>{text}</span>
);

/**
 * The count as a clock and a number.
 *
 * @componentKind render
 */
export const BarCountClock: FC<BarCountClockProps> = ({ n, ink }) => (
    <span className={`ms-auto flex shrink-0 items-center gap-[8px] text-caption font-semibold ${INK[ink]}`}>
        <Icon name="timer" size={BAR_CLOCK_PX} scaleWith={{ role: 'caption' }} />
        {String(n)}
    </span>
);
