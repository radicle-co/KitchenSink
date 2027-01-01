/**
 * @module @commise/ui/dialog-frame — the dialog card's scrolling body: the card's one scroller, holding the host's
 * `DialogContent` and, when `dialogFooterScrolls` says so, the footer as its last item. The scroller shrinks to what
 * the pinned footer leaves, so a tall body scrolls and the footer stays in view. Taps persist through the keyboard
 * (`keyboardShouldPersistTaps="handled"`): with the keyboard up, the first tap on an action must press it, not only
 * close the keyboard.
 *
 * It also hosts the field reveal for its one scroller: a text field inside it that asks while focused is held clear of
 * the body's bottom edge, which the pinned footer and the keyboard shorten; after the cook's own scroll (a drag, the
 * iPhone's status-bar tap) only a field that a shorter body covered is brought back. The host never scrolls a body
 * that has no such field by itself; a tall body still scrolls by hand. A body height that belongs to the pass before
 * the footer moves is not reported to the host (`isBodyHeightBeforeMove`): pinned, a card at its floor reports a body
 * that the move is about to change.
 *
 * The scroller sits in `PinnedFooterScrollRegion`, which holds it at the touch floor through the layout pass that the
 * footer decision lags (`docs/design/compactHeightLayout.md` §3.3, issue #192).
 *
 * @pattern Compound Components — the frame's scrolling part
 * @pattern Context Object — the field reveal host's revealer, handed to the fields in the body
 */
import { useState, type FC, type ReactNode } from 'react';
import { ScrollView } from 'tamagui';

import { FieldRevealContext } from '../fieldReveal/fieldRevealContext.js';
import { revealScrollerOf } from '../fieldReveal/measureField.native.js';
import { RevealSpacer } from '../fieldReveal/RevealSpacer.native.js';
import { useFieldRevealHost } from '../fieldReveal/useFieldRevealHost.native.js';
import { PinnedFooterScrollRegion } from '../layout/PinnedFooterScrollRegion.native.js';
import { isBodyHeightBeforeMove } from './dialogFooterRule.js';
import { useDialogFrame, type LayoutReport } from './dialogFrameContext.native.js';

/** Props for {@link DialogBody}. */
interface DialogBodyProps {
    readonly children: ReactNode;
}

/**
 * The dialog card's scrolling body. The reveal host wraps the host's content, and its viewport reports skip the pass
 * before a footer move.
 *
 * @sideEffect Scrolls its scroller when a field in it asks to be held in view.
 * @componentKind orchestration
 */
export const DialogBody: FC<DialogBodyProps> = ({ children }) => {
    const { footerScrolls, measure } = useDialogFrame();
    // The scroller is held as state, not a ref: the reveal host reads it inside effects and event handlers only.
    const [scroller, setScroller] = useState<object | null>(null);
    const reveal = useFieldRevealHost({ current: revealScrollerOf(scroller) });

    const reportViewport = (event: LayoutReport): void => {
        const body = event.nativeEvent.layout.height;

        if (!isBodyHeightBeforeMove({ footerScrolls, body, content: measure.content, footer: measure.footer })) {
            reveal.onViewportLayout(event);
        }
    };

    return (
        <PinnedFooterScrollRegion>
            {/* `flexGrow` 0: the card is as tall as its content until the avoided box caps it, and then the body
            scrolls. `flexShrink` 1: the pinned footer keeps its height and the body gives way. */}
            <ScrollView
                ref={setScroller}
                keyboardShouldPersistTaps="handled"
                // iOS cuts a `scrollTo` to the scroller's current height, and the keyboard shrinks the body with an
                // animation. A field at the end of the body then gets a reveal that ends short or does nothing, so
                // the scroll may go past the height. Limit: with this prop iOS no longer stops a scroll at the
                // content's end, and the `target` and `start` requests rely on that stop (`centreReveal.ts`). A dialog
                // that sends one needs a bound first. No dialog sends one today.
                scrollToOverflowEnabled
                flexGrow={0}
                flexShrink={1}
                onScrollBeginDrag={reveal.onCookScroll}
                // It reports after the scroll, and no momentum end follows.
                onScrollToTop={() => {
                    reveal.onCookScroll();
                    reveal.onDragEnd();
                }}
                onScrollEndDrag={reveal.onDragEnd}
                onMomentumScrollBegin={reveal.onMomentumBegin}
                onMomentumScrollEnd={reveal.onScrollSettled}
                onLayout={reportViewport}
            >
                <FieldRevealContext.Provider value={reveal.revealer}>{children}</FieldRevealContext.Provider>
                {reveal.spacer === null ? null : <RevealSpacer {...reveal.spacer} />}
            </ScrollView>
        </PinnedFooterScrollRegion>
    );
};
