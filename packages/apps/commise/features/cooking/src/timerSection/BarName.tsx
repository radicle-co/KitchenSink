/**
 * @module BarName — who the closed bar's timer is, and whether it is paused. The factory nests them in the order they
 * stand: beside the time, or on a row of their own after the count.
 */
import type { FC } from 'react';

import type { BarNameProps, TimerWordsProps } from './sectionProps.js';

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

/**
 * The name on a row of its own.
 *
 * @componentKind render
 */
export const BarNameOwnRow: FC<BarNameProps> = ({ name, nameRole }) => (
    <span className={`min-w-0 basis-full break-words text-ink ${BAR_NAME_CLASS[nameRole]}`}>{name}</span>
);

/**
 * "paused".
 *
 * @componentKind render
 */
export const BarPaused: FC<TimerWordsProps> = ({ words }) => (
    <span className="text-body-strong text-ink-soft">{words}</span>
);
