import type { FC } from 'react';

import type { LiveRowLayoutProps } from './sectionProps.js';
import { TimerLine } from './TimerLine.js';

/**
 * A live row: the time, who the timer is, its buttons, and its line under them.
 *
 * @componentKind render
 */
export const LiveRowLayout: FC<LiveRowLayoutProps> = ({ time, name, line, spoken, fraction, fill, children }) => (
    <div className="flex flex-col gap-[8px]">
        <div className="flex items-center gap-[12px]">
            <div role="group" aria-label={spoken} className="flex min-w-0 grow items-center gap-[12px]">
                <span className="font-display text-timer-figure text-ink">{time}</span>
                <span className="flex min-w-0 flex-col">
                    <span className="break-words text-body-strong text-ink">{name}</span>
                    <span className="break-words text-meta text-ink-muted">{line}</span>
                </span>
            </div>
            {children}
        </div>
        <TimerLine fraction={fraction} fill={fill} />
    </div>
);
