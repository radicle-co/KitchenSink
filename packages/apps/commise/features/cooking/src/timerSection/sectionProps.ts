/**
 * @module sectionProps — what the parts of the timer section take, on both platforms. Every string is already the
 * cook's language, and every fit is already decided.
 */
import type { Role } from '@commise/ui/colors';

/** The roles a progress line can be filled with: running, paused and done. */
export type TimerLineFill = Extract<Role, 'progressFill' | 'lineControl' | 'ringing'>;

export interface TimerLineProps {
    /** The share of the time that is left, from 0 to 1. */
    readonly fraction: number;
    readonly fill: TimerLineFill;
}
