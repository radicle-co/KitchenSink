/**
 * @module @commise/ui/dialog-frame — what the frame tells its parts: the title text and the ref that takes
 * screen-reader focus when the window shows. Data only, so the body can draw the heading first in its scroller
 * while the host composes the parts as plain children (`docs/CODING_STANDARDS.md` §11.1).
 *
 * @pattern Context Object — the frame's title and focus target, read by the parts it hosts
 */
import { createContext, useContext, type Ref } from 'react';
import type { TamaguiTextElement } from 'tamagui';

/** The frame's title and the ref that takes the reading cursor on each show. */
export interface DialogFrameContextValue {
    readonly title: string;
    readonly titleRef: Ref<TamaguiTextElement>;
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

/** Whether the footer is the last item of the scroller. Placeholder, replaced by the green step. */
export function useDialogFooterScrolls(): boolean {
    return false;
}
