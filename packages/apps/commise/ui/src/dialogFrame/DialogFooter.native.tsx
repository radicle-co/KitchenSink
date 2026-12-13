/**
 * @module @commise/ui/dialog-frame — the dialog card's pinned footer, under the body's scroller and always in view. A
 * dialog that asks a question keeps its answers on screen however tall its body grows (designer ruling 2026-11-11).
 *
 * A render component.
 *
 * @pattern Compound Components — the frame's pinned part
 * @componentKind render
 */
import type { FC, ReactNode } from 'react';
import { YStack } from 'tamagui';

/** Props for {@link DialogFooter}. */
export interface DialogFooterProps {
    readonly children: ReactNode;
}

export const DialogFooter: FC<DialogFooterProps> = ({ children }) => (
    <YStack paddingHorizontal="$5" paddingBottom="$5" paddingTop="$2">
        {children}
    </YStack>
);
