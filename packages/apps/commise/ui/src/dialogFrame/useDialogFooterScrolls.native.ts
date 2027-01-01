/**
 * @module @commise/ui/dialog-frame — the card's footer decision (`DialogCard` decides), for the frame's own two footer
 * places. It is internal to the frame: a host places its footer with `DialogFooterInBody` and `DialogFooterPinned`.
 *
 * @pattern Context Object — the card's footer decision, read by the frame's footer places
 */
import { useDialogFrame } from './dialogFrameContext.native.js';

/**
 * Whether the card's footer is the last item of the scroller.
 *
 * @returns `true` when `dialogFooterScrolls` decided the footer moves.
 * @throws Error when called outside a `DialogFrame`.
 */
export function useDialogFooterScrolls(): boolean {
    return useDialogFrame().footerScrolls;
}
