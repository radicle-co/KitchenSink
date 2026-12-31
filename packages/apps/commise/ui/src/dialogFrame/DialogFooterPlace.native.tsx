/**
 * @module @commise/ui/dialog-frame — the two places of a dialog's one footer element. A host nests the same element in
 * both: `FooterInBody` as the last child of `DialogBody`, `FooterPinned` after it. Each draws its children only when
 * the frame's footer rule puts the footer there, so no host writes the rule itself.
 *
 * @pattern Compound Components — the frame's footer places, reading the frame's footer decision
 */
import type { FC, ReactNode } from 'react';

import { useDialogFooterScrolls } from './useDialogFooterScrolls.native.js';

/** Props for {@link FooterInBody} and {@link FooterPinned}. */
interface FooterPlaceProps {
    readonly children: ReactNode;
}

/**
 * The footer's place inside the scroller.
 *
 * @componentKind orchestration
 */
export const FooterInBody: FC<FooterPlaceProps> = ({ children }) => (useDialogFooterScrolls() ? children : null);

/**
 * The footer's place under the scroller.
 *
 * @componentKind orchestration
 */
export const FooterPinned: FC<FooterPlaceProps> = ({ children }) => (useDialogFooterScrolls() ? null : children);
