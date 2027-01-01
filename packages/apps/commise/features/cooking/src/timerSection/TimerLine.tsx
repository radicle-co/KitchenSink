import type { FC } from 'react';

import type { TimerLineProps } from './sectionProps.js';

const FILL = {
    progressFill: 'var(--color-progress-fill)',
    lineControl: 'var(--color-line-control)',
    ringing: 'var(--color-ringing)',
} as const;

/**
 * The line that shrinks as a timer runs. It is decoration: the time is said by the control that holds it.
 *
 * @componentKind render
 */
export const TimerLine: FC<TimerLineProps> = ({ fraction, fill }) => (
    <span aria-hidden className="block h-[5px] w-full overflow-hidden rounded-[3px] bg-progress-track">
        <span
            className="block h-full rounded-[3px]"
            style={{ width: `${String(fraction * 100)}%`, backgroundColor: FILL[fill] }}
        />
    </span>
);
