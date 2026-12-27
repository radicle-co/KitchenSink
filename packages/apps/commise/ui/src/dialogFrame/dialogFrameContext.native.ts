/**
 * @module @commise/ui/dialog-frame — what the card tells its parts: the title text and the ref that takes
 * screen-reader focus when the window shows, the heights the footer rule reads, the `onLayout` handlers that report
 * them, and the width memento the footer's actions restore from. Data only, so the content can draw the heading first
 * in the scroller while the host composes the parts as plain children (`docs/CODING_STANDARDS.md` §11.1).
 *
 * @pattern Context Object — the card's title, focus target and footer measures, read by the parts it hosts
 */
import { createContext, useContext, type Ref } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import type { TamaguiTextElement } from 'tamagui';

import type { DialogActionsWidthMemento } from '../dialogActions/dialogActionsWidth.js';
import type { DialogFooterMeasure } from './dialogFooterRule.js';

/** What a layout report carries that the frame reads: the box's height. */
export type LayoutReport = Pick<LayoutChangeEvent, 'nativeEvent'>;

/** The card's title, its focus ref, and what the footer rule reads and is fed by. */
export interface DialogFrameContextValue {
    readonly title: string;
    /** Takes the reading cursor on each show. */
    readonly titleRef: Ref<TamaguiTextElement>;
    /** Whether the footer is the last item of the scroller (`dialogFooterScrolls`). */
    readonly footerScrolls: boolean;
    /** The last reported heights of the card, the content and the footer. */
    readonly measure: DialogFooterMeasure;
    /** For the content's frame. */
    readonly onContentLayout: (event: LayoutReport) => void;
    /** For the footer, in whichever place it is. */
    readonly onFooterLayout: (event: LayoutReport) => void;
    /** Held above the footer's move, so the remounted actions start as the form they had. */
    readonly actionsWidth: DialogActionsWidthMemento;
}

const DialogFrameContext = createContext<DialogFrameContextValue | undefined>(undefined);

export const DialogFrameProvider = DialogFrameContext.Provider;

/**
 * The frame the calling part sits in.
 *
 * @throws Error when called outside a `DialogFrame`.
 */
export function useDialogFrame(): DialogFrameContextValue {
    const value = useContext(DialogFrameContext);

    if (value === undefined) {
        throw new Error('DialogBody belongs inside a DialogFrame.');
    }

    return value;
}

/**
 * Whether the card's footer is the last item of the scroller. A host reads it to place its one footer element: after
 * the content inside `DialogBody` when `true`, under the body when `false`.
 *
 * @returns `true` when the footer is taller than half the card and the card does not show everything.
 * @throws Error when called outside a `DialogFrame`.
 */
export function useDialogFooterScrolls(): boolean {
    return useDialogFrame().footerScrolls;
}
