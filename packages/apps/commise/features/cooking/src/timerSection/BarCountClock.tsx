/**
 * @module BarCountClock — the count as a clock before the number, where the words do not fit.
 */
import { Icon } from '@commise/ui/icon';
import type { FC } from 'react';

import { BAR_COUNT_INK } from './BarCountWords.js';
import { BAR_CLOCK_PX } from './barFit.js';
import type { BarCountClockProps } from './sectionProps.js';

/**
 * The count as a clock and a number.
 *
 * @componentKind render
 */
export const BarCountClock: FC<BarCountClockProps> = ({ n, ink }) => (
    <span className={`ms-auto flex shrink-0 items-center gap-[8px] text-caption font-semibold ${BAR_COUNT_INK[ink]}`}>
        <Icon name="timer" size={BAR_CLOCK_PX} scaleWith={{ role: 'caption' }} />
        {String(n)}
    </span>
);
