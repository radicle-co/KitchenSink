/**
 * @module @commise/ui/dialog-frame — the footer's place inside the scroller. A host nests its one footer element here,
 * as the last child of `DialogBody`, and again in `DialogFooterPinned`; the frame's footer rule draws one of the two.
 *
 * @pattern Compound Components — one of the frame's two footer places, reading the frame's footer decision
 */
import type { FC, ReactNode } from 'react';

import { useDialogFooterScrolls } from './useDialogFooterScrolls.native.js';

/** Props for {@link DialogFooterInBody}. */
interface DialogFooterInBodyProps {
    readonly children: ReactNode;
}

/**
 * The footer's place inside the scroller.
 *
 * @componentKind orchestration
 */
export const DialogFooterInBody: FC<DialogFooterInBodyProps> = ({ children }) =>
    useDialogFooterScrolls() ? children : null;
