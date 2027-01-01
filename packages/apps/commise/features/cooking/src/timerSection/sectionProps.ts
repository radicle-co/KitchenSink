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
    /** The section's side pads on native (px). The web reads `PAGE_CLASS.section`. */
    readonly side: number;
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

/** A sign-only button of a row. */
export interface RowControl {
    /** The id the button answers to when the screen sends focus to it. */
    readonly focusId?: string;
    readonly accessibilityLabel: string;
    readonly onPress: () => void;
}

/** A running or paused row. `toggle` is the pause button of one and the resume button of the other. */
export interface LiveTrayRowProps {
    readonly time: string;
    readonly name: string;
    /** Where the timer is: its step, or its recipe. */
    readonly line: string;
    /** The name of the row. */
    readonly spoken: string;
    readonly fraction: number;
    readonly toggle: RowControl;
    readonly cancel: RowControl;
}

/** What both live rows are laid out from. The buttons are children. */
export interface LiveRowLayoutProps extends Pick<LiveTrayRowProps, 'time' | 'name' | 'line' | 'spoken' | 'fraction'> {
    readonly fill: TimerLineFill;
    readonly children: ReactNode;
}

/** A worded button of a row. */
export interface RowAction extends RowControl {
    readonly label: string;
}

/** A row button that takes the focus by request. */
export type FocusedRowAction = RowAction & { readonly focusId: string };

export interface CancelledTrayRowProps {
    readonly name: string;
    readonly line: string;
    readonly spoken: string;
    /** Why Undo did not bring the timer back. */
    readonly refusal: string | undefined;
    readonly undo: FocusedRowAction;
}

export interface DoneTrayRowProps {
    readonly name: string;
    readonly line: string;
    readonly spoken: string;
    /** Where the two buttons stand, as `doneRowForm` decided for all done rows. */
    readonly buttons: 'beside' | 'under';
    readonly add: RowAction;
    readonly stop: FocusedRowAction;
    /** The step's words, under the name. */
    readonly children?: ReactNode;
}

export interface TimerTrayProps {
    /** What Back does. */
    readonly onClose: () => void;
    /** The heading and the rows. */
    readonly children: ReactNode;
}

export interface TrayHeadingProps {
    /** The section's side pads on native (px). The web reads `PAGE_CLASS.section`. */
    readonly side: number;
    /** "2 timers". */
    readonly heading: string;
    readonly close: { readonly label: string; readonly onPress: () => void };
    /** How far Close reaches above and below its row, so that the row keeps its height (px). */
    readonly closeBleed: number;
}

export interface TrayRowsProps {
    /** The name of the scroller. */
    readonly label: string;
    readonly children: ReactNode;
}

export interface TrayRowFrameProps {
    /** The section's side pads on native (px). The web reads `PAGE_CLASS.section`. */
    readonly side: number;
    readonly ground: 'paperRaised' | 'ringing';
    /** The space above the row (px). */
    readonly above: 8 | 12;
    readonly children: ReactNode;
}

export interface StartButtonProps {
    readonly label: string;
    /** Why the last Start did not start a timer. */
    readonly refusal: string | undefined;
    readonly onPress: () => void;
}

/** One line of words: the line that takes Start's place, and the first timer's hint. */
export interface TimerWordsProps {
    readonly words: string;
}

export interface FinishQuestionProps {
    readonly words: string;
    readonly back: { readonly label: string; readonly onPress: () => void };
    readonly stop: { readonly label: string; readonly onPress: () => void };
    readonly keep: { readonly label: string; readonly onPress: () => void };
}

export interface PullAreaProps {
    readonly onPull: () => void;
    readonly children: ReactNode;
}
