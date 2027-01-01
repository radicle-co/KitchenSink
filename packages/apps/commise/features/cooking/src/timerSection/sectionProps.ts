/**
 * @module sectionProps — what the parts of the timer section take, on both platforms. Every string is already the
 * cook's language, and every fit is already decided.
 */
import type { Role } from '@commise/ui/colors';
import type { ReactNode } from 'react';

/** The roles a progress line can be filled with: running and paused. */
export type TimerLineFill = Extract<Role, 'progressFill' | 'lineControl'>;

export interface TimerLineProps {
    /** The share of the time that is left, from 0 to 1. */
    readonly fraction: number;
    readonly fill: TimerLineFill;
}

/** What the grab bar is drawn in: its own grey, or the amber's ink. */
export interface GrabBarProps {
    readonly fill: 'lineControl' | 'onRinging';
}

export interface BarCountWordsProps {
    readonly text: string;
    readonly ink: 'inkMuted' | 'onRinging';
}

export interface BarCountClockProps {
    readonly n: number;
    readonly ink: 'inkMuted' | 'onRinging';
}

/** What both closed bars take. The count at the end of the bar is a child. */
interface ClosedBarProps {
    readonly children?: ReactNode;
    /** The name of the whole button. */
    readonly spoken: string;
    readonly onPress: () => void;
}

export interface TimerBarProps extends ClosedBarProps {
    readonly time: string;
    readonly name: string | undefined;
    /** The type role the name was measured in. */
    readonly nameRole: 'timerFigure' | 'timerName' | 'body';
    readonly nameOwnRow: boolean;
    readonly pausedWord: string | undefined;
    readonly fraction: number;
}

export interface DoneBarProps extends ClosedBarProps {
    /** The names, or "2 timers" where the names do not fit. */
    readonly name: string;
    readonly doneWord: string | undefined;
    /** The rows under the name: how long ago, the other recipe and what a tap does, already joined as they fit. */
    readonly lines: readonly string[];
}
