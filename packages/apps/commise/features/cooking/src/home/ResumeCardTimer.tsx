/**
 * @module home/ResumeCardTimer — the timer of a card.
 *
 * @pattern Compound Component — its parts nest as plain children
 */
import type { FC } from 'react';

import { TimerLine } from '../timerSection/TimerLine.js';
import type { ResumeTimerView } from './resumeTimerView.js';

/**
 * The timer that matters now: its time, its name, how many there are and the line that empties.
 *
 * @componentKind orchestration
 */
export const ResumeCardTimer: FC<{ readonly timer: ResumeTimerView }> = ({ timer }) => (
    <div className="mx-[10px] mt-4 tabular-nums">
        <p className="sr-only">{timer.spoken}</p>
        <div aria-hidden="true" className="flex flex-wrap items-baseline gap-x-3.5">
            <span className={`text-figure-large ${timer.paused ? 'text-ink-muted' : 'text-ink'}`}>{timer.time}</span>
            <span className="min-w-0 flex-auto font-display text-lg font-semibold leading-6 text-ink [overflow-wrap:anywhere]">
                {timer.name}
                {timer.note === undefined ? null : (
                    <span className="font-body text-base font-medium text-ink-muted"> {timer.note}</span>
                )}
            </span>
            {timer.count === undefined ? null : (
                <span className="ms-auto text-caption text-ink-muted">{timer.count}</span>
            )}
            <span className="mt-2 basis-full">
                <TimerLine fraction={timer.fraction} fill={timer.fill} />
            </span>
        </div>
    </div>
);
