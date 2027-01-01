import type { FC } from 'react';

import { TimerLine } from '../timerSection/TimerLine.js';
import { ResumeTimerWords } from './ResumeTimerWords.js';
import type { ResumeTimerView } from './resumeTimerView.js';

/**
 * The timer that matters now: its time, its name, how many there are and the line that empties.
 *
 * @componentKind render
 */
export const ResumeCardTimer: FC<{ readonly timer: ResumeTimerView }> = ({ timer }) => (
    <div className="mx-[10px] mt-4 tabular-nums">
        <p className="sr-only">{timer.spoken}</p>
        <div aria-hidden="true">
            <div className="flex flex-wrap items-baseline gap-x-3.5">
                <span className={`text-figure-large ${timer.paused ? 'text-ink-muted' : 'text-ink'}`}>
                    {timer.time}
                </span>
                {timer.beside === undefined ? null : <ResumeTimerWords words={timer.beside} />}
                {timer.count === undefined ? null : (
                    <span className="ms-auto text-caption text-ink-muted">{timer.count}</span>
                )}
            </div>
            {timer.below === undefined ? null : (
                <div>
                    <ResumeTimerWords words={timer.below} />
                </div>
            )}
            <div className="mt-2">
                <TimerLine fraction={timer.fraction} fill={timer.fill} />
            </div>
        </div>
    </div>
);
