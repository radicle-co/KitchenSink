import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import { gapCss } from '@commise/ui/gap';
import type { FC } from 'react';

import { PAGE_CLASS } from '../page/pageLayout.js';
import { GrabBar } from './GrabBar.js';
import type { TimerBarProps } from './sectionProps.js';
import { TimerLine } from './TimerLine.js';
import { TIMER_SECTION_FOCUS_ID } from './timerFocusIds.js';
import { useTimerFocus } from './useTimerFocus.js';

const TIME_INK = { ink: 'text-ink', inkSoft: 'text-ink-soft' } as const;

/**
 * The closed section of a running or paused timer: one button that opens the tray.
 *
 * @componentKind render
 */
export const TimerBar: FC<TimerBarProps> = ({ time, timeInk, fill, fraction, children, spoken, onPress }) => (
    <button
        type="button"
        aria-expanded={false}
        aria-label={spoken}
        onClick={onPress}
        className={`flex w-full flex-col gap-[12px] relative text-start ${PAGE_CLASS.section} ${PAGE_CLASS.barAbove} ${FOCUS_RING_CLASS.inset}`}
        {...useTimerFocus<HTMLButtonElement>(TIMER_SECTION_FOCUS_ID)}
    >
        <GrabBar fill="lineControl" />
        <span
            className="flex min-h-[max(48px,1.5rem+16px)] w-full flex-wrap content-center items-baseline"
            style={{ columnGap: gapCss('between', 'timerFigure') }}
        >
            <span className={`font-display text-timer-figure tabular-nums lining-nums ${TIME_INK[timeInk]}`}>
                {time}
            </span>
            {children}
        </span>
        <TimerLine fraction={fraction} fill={fill} />
    </button>
);
