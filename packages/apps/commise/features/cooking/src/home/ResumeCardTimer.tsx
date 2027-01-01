import type { FC } from 'react';

import { TimerLine } from '../timerSection/TimerLine.js';
import type { ResumeTimerView } from './resumeTimerView.js';

/**
 * The timer that matters now: its time, its name, how many there are and the line that empties.
 *
 * @componentKind render
 */
export const ResumeCardTimer: FC<{ readonly timer: ResumeTimerView }> = ({ timer }) => {
    const name = (
        <span
            key="name"
            className={`min-w-0 flex-auto font-display text-lg font-semibold leading-6 text-ink [overflow-wrap:anywhere] ${timer.nameBelow ? 'basis-full' : ''}`}
        >
            {timer.name}
            {timer.note === undefined ? null : (
                <span className="font-body text-base font-medium text-ink-muted"> {timer.note}</span>
            )}
        </span>
    );
    const count =
        timer.count === undefined ? null : (
            <span key="count" className="ms-auto text-caption text-ink-muted">
                {timer.count}
            </span>
        );

    return (
        <div className="mx-[10px] mt-4 tabular-nums">
            <p className="sr-only">{timer.spoken}</p>
            <div aria-hidden="true" className="flex flex-wrap items-baseline gap-x-3.5">
                <span className={`text-figure-large ${timer.paused ? 'text-ink-muted' : 'text-ink'}`}>
                    {timer.time}
                </span>
                {timer.nameBelow ? [count, name] : [name, count]}
                <span className="mt-2 basis-full">
                    <TimerLine fraction={timer.fraction} fill={timer.fill} />
                </span>
            </div>
        </div>
    );
};
