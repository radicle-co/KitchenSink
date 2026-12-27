/**
 * @module @commise/ui/dialog-frame — the dialog card's footer: the actions, under the body's scroller or, when
 * `dialogFooterScrolls` says so, the last item of it. A dialog that asks a question keeps its answers on screen however
 * tall its body grows (designer ruling 2026-11-11).
 *
 * It owns the footer's padding, reports its height from either place, and provides the card's actions' width memento
 * to the actions it holds, so its height is the same in both places (`layout/pinnedFooter.ts`).
 *
 * @pattern Compound Components — the frame's footer part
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
            <YStack
                testID="dialogFooter"
                paddingHorizontal="$5"
                paddingBottom="$5"
                paddingTop="$2"
                onLayout={onFooterLayout}
            >
                {children}
            </YStack>
        </DialogActionsWidthContext.Provider>
    );
};
