import type { FC } from 'react';

import type { LiveRowLayoutProps } from './sectionProps.js';
import { timeParts } from './timeParts.js';
import { TimerLine } from './TimerLine.js';

const TIME_INK = { ink: 'text-ink', inkSoft: 'text-ink-soft' } as const;

/**
 * A live row: the time in its own column, who the timer is, its buttons, and its line under them. On a narrow page the
 * words take the first line, and the time and the buttons the second.
 *
 * @componentKind render
 */
export const LiveRowLayout: FC<LiveRowLayoutProps> = ({
    time,
    timeInk,
    name,
    line,
    spoken,
    fraction,
    fill,
    children,
}) => (
    <div className="flex flex-col gap-[8px]">
        <div className="flex flex-wrap items-center gap-x-[12px] gap-y-[4px] [@media(max-width:15rem)]:mb-[4px]">
            {/* The row's spoken name says the time. */}
            <span
                aria-hidden
                className={`min-w-[6.25rem] shrink-0 whitespace-nowrap font-display text-timer-figure tabular-nums lining-nums [@media(max-width:15rem)]:grow ${TIME_INK[timeInk]}`}
            >
                {timeParts(time).map((part, index) => (
                    <span key={index} className={part.unit ? '[@media(max-width:11rem)]:text-label' : undefined}>
                        {part.text}
                    </span>
                ))}
            </span>
            <div
                role="group"
                aria-label={spoken}
                className="flex min-w-0 flex-1 flex-col [@media(max-width:15rem)]:order-first [@media(max-width:15rem)]:basis-full [@media(max-width:15rem)]:flex-row [@media(max-width:15rem)]:flex-wrap [@media(max-width:15rem)]:items-baseline [@media(max-width:15rem)]:gap-x-[max(16px,0.75rem)]"
            >
                <span className="break-words text-body-strong text-ink">{name}</span>
                {line === undefined ? null : <span className="break-words text-meta text-ink-muted">{line}</span>}
            </div>
            {children}
        </div>
        <TimerLine fraction={fraction} fill={fill} />
    </div>
);
