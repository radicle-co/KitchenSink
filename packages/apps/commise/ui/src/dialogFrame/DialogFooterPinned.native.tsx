/**
 * @module @commise/ui/dialog-frame — the footer's place under the scroller. A host nests its one footer element here,
 * after `DialogBody`, and again in `DialogFooterInBody`; the frame's footer rule draws one of the two.
 *
 * @pattern Compound Components — one of the frame's two footer places, reading the frame's footer decision
 */
import type { FC, ReactNode } from 'react';

import { useDialogFooterScrolls } from './useDialogFooterScrolls.native.js';

/** Props for {@link DialogFooterPinned}. */
interface DialogFooterPinnedProps {
    readonly children: ReactNode;
}

/**
 * The footer's place under the scroller.
 *
 * @componentKind orchestration
 */
export const DialogFooterPinned: FC<DialogFooterPinnedProps> = ({ children }) =>
    useDialogFooterScrolls() ? null : children;
