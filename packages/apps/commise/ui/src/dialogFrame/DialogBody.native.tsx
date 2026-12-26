/**
 * @module @commise/ui/dialog-frame — the dialog card's scrolling body: the title first, then the host's content, in the
 * card's one scroller. The scroller shrinks to what the footer leaves, so a tall body scrolls and the footer stays in
 * view. Taps persist through the keyboard (`keyboardShouldPersistTaps="handled"`): with the keyboard up, the first
 * tap on
 * an action must press it, not only close the keyboard.
 *
 * It also hosts the field reveal for its one scroller: a text field inside it that asks while focused is held clear of
 * the body's bottom edge, which the pinned footer and the keyboard shorten. The host never scrolls a body that has no
 * such field by itself; a tall body still scrolls by hand.
 *
 * @pattern Compound Components — the frame's scrolling part, reading the frame's title through context
 * @pattern Context Object — the field reveal host's revealer, handed to the fields in the body
 */
import { useState, type FC, type ReactNode } from 'react';
import { ScrollView, YStack } from 'tamagui';

import { FieldRevealContext } from '../fieldReveal/fieldRevealContext.js';
import { revealScrollerOf } from '../fieldReveal/measureField.native.js';
import { RevealSpacer } from '../fieldReveal/RevealSpacer.native.js';
import { useFieldRevealHost } from '../fieldReveal/useFieldRevealHost.native.js';
import { Text } from '../text/Text.native.js';
import { useDialogFrame } from './dialogFrameContext.native.js';

/** Props for {@link DialogBody}. */
export interface DialogBodyProps {
    readonly children: ReactNode;
}

/**
 * The dialog card's scrolling body. The title and its focus ref come from the frame it sits in, and the reveal host
 * wraps the content.
 *
 * @sideEffect Scrolls its scroller when a field in it asks to be held in view.
 * @componentKind orchestration
 */
export const DialogBody: FC<DialogBodyProps> = ({ children }) => {
    const { title, titleRef } = useDialogFrame();
    // The scroller is held as state, not a ref: the reveal host reads it inside effects and event handlers only.
    const [scroller, setScroller] = useState<object | null>(null);
    const reveal = useFieldRevealHost({ current: revealScrollerOf(scroller) });

    return (
        // `flexGrow` 0: the card is as tall as its content until the avoided box caps it, and then the body scrolls.
        // `flexShrink` 1: the pinned footer keeps its height and the body gives way.
        <ScrollView
            ref={setScroller}
            keyboardShouldPersistTaps="handled"
            // iOS cuts a `scrollTo` to the scroller's current height, and the keyboard shrinks the body with an
            // animation. A field at the end of the body then gets a reveal that ends short or does nothing, so the
            // scroll may go past the height. Limit: with this prop iOS no longer stops a scroll at the content's end,
            // and the `target` and `start` requests rely on that stop (`centreReveal.ts`). A dialog that sends one
            // needs a bound first. No dialog sends one today.
            scrollToOverflowEnabled
            flexGrow={0}
            flexShrink={1}
            onLayout={reveal.onViewportLayout}
        >
            <FieldRevealContext.Provider value={reveal.revealer}>
                <YStack padding="$5" gap="$3">
                    <Text ref={titleRef} role="heading" typeRole="sectionTitle">
                        {title}
                    </Text>
                    {children}
                </YStack>
            </FieldRevealContext.Provider>
            {reveal.spacer === null ? null : <RevealSpacer {...reveal.spacer} />}
        </ScrollView>
    );
};
