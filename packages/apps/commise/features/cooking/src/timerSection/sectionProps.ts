/**
 * @module sectionProps — what the parts of the timer section take, on both platforms. Every string is already the
 * cook's language, and every fit is already decided.
 */
import type { Role } from '@commise/ui/colors';
import type { IconName } from '@commise/ui/icon';
import type { ReactNode } from 'react';

import type { FrameEdges } from '../page/pageLayout.js';

/** The roles a progress line can be filled with: running and paused. */
type TimerLineFill = Extract<Role, 'progressFill' | 'lineControl'>;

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
    readonly ink: 'inkSoft' | 'onRinging';
}

export interface BarCountClockProps {
    readonly n: number;
    readonly ink: 'inkSoft' | 'onRinging';
}

/** What both closed bars take. The count at the end of the bar is a child. */
interface ClosedBarProps {
    /** The section's pads on native (px). The web reads `PAGE_CLASS`. */
    readonly edges: FrameEdges['section'];
    readonly children?: ReactNode;
    /** The name of the whole button. */
    readonly spoken: string;
    readonly onPress: () => void;
}

/** The role a closed bar's name was measured and is drawn in. */
export type BarNameRole = 'timerFigure' | 'timerName' | 'timerNameNarrow';

export interface BarNameProps {
    readonly name: string;
    readonly nameRole: BarNameRole;
}

export interface TimerBarProps extends ClosedBarProps {
    readonly time: string;
    /** `inkSoft` while paused. */
    readonly timeInk: 'ink' | 'inkSoft';
    readonly fill: TimerLineFill;
    readonly fraction: number;
}

export interface DoneBarProps extends ClosedBarProps {
    /** The names, or "2 timers" where the names do not fit. */
    readonly name: string;
    readonly nameRole: BarNameRole;
    readonly doneWord: string | undefined;
    /** The rows under the name: how long ago, the other recipe and what a tap does, already joined as they fit. */
    readonly lines: readonly string[];
}

/** A sign-only button of a row. */
interface RowControl {
    /** The id the button answers to when the screen sends focus to it. */
    readonly focusId?: string;
    readonly accessibilityLabel: string;
    readonly onPress: () => void;
}

/** A running or paused row. `toggle` is the pause button of one and the resume button of the other. */
export interface LiveTrayRowProps {
    readonly time: string;
    readonly name: string;
    /** Where the timer is: its step, or its recipe. None when the name says it already. */
    readonly line: string | undefined;
    /** The name of the row. */
    readonly spoken: string;
    readonly fraction: number;
    readonly toggle: RowControl;
    readonly cancel: RowControl;
}

/** What both live rows are laid out from. The buttons are children. */
export interface LiveRowLayoutProps extends Pick<LiveTrayRowProps, 'time' | 'name' | 'line' | 'spoken' | 'fraction'> {
    /** `inkSoft` while paused. */
    readonly timeInk: 'ink' | 'inkSoft';
    readonly fill: TimerLineFill;
    readonly children: ReactNode;
}

/** A worded button of a row. */
interface RowAction extends RowControl {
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
    /** `cardTitle`, the tighter leading, on the narrowest page only. */
    readonly nameRole: 'bodyStrong' | 'cardTitle';
    /** "Done 2 min ago", or nothing on the narrowest page, where it stands after the words. */
    readonly line: string | undefined;
    readonly spoken: string;
    /** The buttons, then the step's words. */
    readonly children?: ReactNode;
}

export interface DoneRowWordsProps {
    /** From the row's edge (px), as `doneWordsInsetOf` says. */
    readonly inset: 0 | 60;
    readonly children?: ReactNode;
}

export interface DoneRowButtonsProps {
    readonly add: RowAction;
    readonly stop: FocusedRowAction;
}

export interface TimerTrayProps {
    /** What Back does. */
    readonly onClose: () => void;
    /** The heading and the rows. */
    readonly children: ReactNode;
}

export interface TrayHeadingProps {
    /** "2 timers". */
    readonly heading: string;
    readonly close: { readonly label: string; readonly onPress: () => void };
    /** How far Close reaches above and below its row, so that the row keeps its height (px). */
    readonly closeBleed: number;
}

export interface TrayScrollerProps {
    /** The name of the scroller. */
    readonly label: string;
    readonly children: ReactNode;
}

export interface TrayHeightProps {
    /** The height that shows four whole rows, where there are more. */
    readonly maxHeight?: number | undefined;
    readonly children: ReactNode;
}

export interface TrayRowFrameProps {
    /** The side pads on native (px). The web reads `PAGE_CLASS.openSection`. */
    readonly start: number;
    readonly end: number;
    /** The space above the row (px). */
    readonly above: 8 | 12;
    readonly children: ReactNode;
}

export interface StartButtonProps {
    /** The clock, where it fits. */
    readonly icon: IconName | undefined;
    readonly label: string;
    /** Why the last Start did not start a timer. */
    readonly refusal: string | undefined;
    readonly onPress: () => void;
}

/** One line of words: the line that takes Start's place, and the first timer's hint. */
export interface StartedLineProps {
    readonly words: string;
    /** The clock, where it fits. */
    readonly icon: IconName | undefined;
    /** The line's name to a screen reader. */
    readonly spoken: string;
}

export interface TimerWordsProps {
    readonly words: string;
}

export interface FinishChoiceProps {
    readonly words: string;
    readonly children: ReactNode;
}

export interface FinishButtonsProps {
    readonly back: { readonly label: string; readonly icon?: IconName; readonly onPress: () => void };
    readonly stop: { readonly label: string; readonly onPress: () => void };
    readonly keep: { readonly label: string; readonly onPress: () => void };
}

/** The Finish question as the dock takes it: the words, and what its three buttons do. */
export interface FinishQuestionProps extends FinishButtonsProps {
    readonly words: string;
}

export interface PullAreaProps {
    readonly onPull: () => void;
    readonly children: ReactNode;
}

/** The open section's top, in px. The web reads `PAGE_CLASS.openStrip`. */
export interface OpenStripProps {
    readonly strip: number;
    readonly bar: number;
}

/** The open section's side pads, in px. The web reads `PAGE_CLASS.openSection`. */
export interface SectionSidesProps {
    readonly start: number;
    readonly end: number;
    readonly children: ReactNode;
}
