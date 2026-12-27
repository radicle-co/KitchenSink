/**
 * @module @commise/ui/dialog-frame — the dialog card's footer: the actions, under the body's scroller and in view while
 * the card is taller than the footer needs, and the last item of the scroller when the footer is taller than half of a
 * card that does not show everything (`dialogFooterScrolls`). A dialog that asks a question keeps its answers on
 * screen however tall its body grows (designer ruling 2026-11-11), and on a card too low to hold the field and the
 * answers together the cook reaches both by scrolling.
 *
 * It owns the footer's padding, reports its height from either place, and holds the actions' width memento for the
 * footer it may move, so its height is the same in both places (`layout/pinnedFooter.ts`).
 *
 * @pattern Compound Components — the frame's footer part
 * @pattern Memento — the actions' last width, provided to the footer so a move does not change its height
 */
import type { FC, ReactNode } from 'react';
import { YStack } from 'tamagui';

import { DialogActionsWidthContext } from '../dialogActions/dialogActionsWidth.js';
import { useDialogFrame } from './dialogFrameContext.native.js';

/** Props for {@link DialogFooter}. */
export interface DialogFooterProps {
    readonly children: ReactNode;
}

/**
 * The dialog card's footer. It reports its height and holds the actions' memento through the frame's context.
 *
 * @componentKind orchestration
 */
export const DialogFooter: FC<DialogFooterProps> = ({ children }) => {
    const { onFooterLayout, actionsWidth } = useDialogFrame();

    return (
        <DialogActionsWidthContext.Provider value={actionsWidth}>
            <YStack paddingHorizontal="$5" paddingBottom="$5" paddingTop="$2" onLayout={onFooterLayout}>
                {children}
            </YStack>
        </DialogActionsWidthContext.Provider>
    );
};
