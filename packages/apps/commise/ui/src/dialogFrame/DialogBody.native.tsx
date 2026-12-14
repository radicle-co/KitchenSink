/**
 * @module @commise/ui/dialog-frame — the dialog card's scrolling body: the title first, then the host's content, in the
 * card's one scroller. The scroller shrinks to what the footer leaves, so a tall body scrolls and the footer stays in
 * view. Taps persist through the keyboard (`keyboardShouldPersistTaps="handled"`): with the keyboard up, the first
 * tap on
 * an action must press it, not only close the keyboard.
 *
 * @pattern Compound Components — the frame's scrolling part, reading the frame's title through context
 */
import type { FC, ReactNode } from 'react';
import { ScrollView, YStack } from 'tamagui';

import { Text } from '../text/Text.native.js';
import { useDialogFrame } from './dialogFrameContext.native.js';

/** Props for {@link DialogBody}. */
export interface DialogBodyProps {
    readonly children: ReactNode;
}

/**
 * The dialog card's scrolling body. A render component: the title and its focus ref come from the frame it sits in.
 *
 * @componentKind render
 */
export const DialogBody: FC<DialogBodyProps> = ({ children }) => {
    const { title, titleRef } = useDialogFrame();

    return (
        // `flexGrow` 0: the card is as tall as its content until the avoided box caps it, and then the body scrolls.
        // `flexShrink` 1: the pinned footer keeps its height and the body gives way.
        <ScrollView keyboardShouldPersistTaps="handled" flexGrow={0} flexShrink={1}>
            <YStack padding="$5" gap="$3">
                <Text ref={titleRef} role="heading" typeRole="sectionTitle">
                    {title}
                </Text>
                {children}
            </YStack>
        </ScrollView>
    );
};
