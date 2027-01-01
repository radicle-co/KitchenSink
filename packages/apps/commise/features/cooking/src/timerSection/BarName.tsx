/**
 * @module BarName — who the closed bar's timer is, beside the time.
 */
import type { FC } from 'react';

import type { BarNameProps } from './sectionProps.js';

/** The class of each role the bar's name is set in. */
export const BAR_NAME_CLASS = {
    timerFigure: 'font-display text-timer-figure',
    timerName: 'font-display text-timer-name',
    timerNameNarrow: 'font-display text-timer-name-narrow',
} as const;

/**
 * The name beside the time.
 *
 * @componentKind render
 */
export const BarName: FC<BarNameProps> = ({ name, nameRole }) => (
    <span className={`min-w-0 break-words text-ink ${BAR_NAME_CLASS[nameRole]}`}>{name}</span>
);
