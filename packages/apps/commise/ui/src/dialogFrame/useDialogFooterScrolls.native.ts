/**
 * @module @commise/ui/dialog-frame — what a host reads to place its one footer element (`DialogCard` decides).
 *
 * @pattern Context Object — the card's footer decision, read by the host that composes the parts
 */
import { useDialogFrame } from './dialogFrameContext.native.js';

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
