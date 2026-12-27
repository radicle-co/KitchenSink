/**
 * @module @commise/ui/dialog-frame — the dialog card's content: the title first, then the host's children, in the
 * card's scroller. It reports its own height, which the footer rule reads (a card that shows everything keeps its footer
 * where it is). The footer never sits inside it: the footer's own part reports its height.
 *
 * @pattern Compound Components — the frame's content part, reading the frame's title through context
 */
import type { FC, ReactNode } from 'react';
import { YStack } from 'tamagui';

import { Text } from '../text/Text.native.js';
import { useDialogFrame } from './dialogFrameContext.native.js';

/** Props for {@link DialogContent}. */
export interface DialogContentProps {
    readonly children: ReactNode;
}

/**
 * The title and the children, padded. It reports its height through the frame's context.
 *
 * @componentKind orchestration
 */
export const DialogContent: FC<DialogContentProps> = ({ children }) => {
    const { title, titleRef, onContentLayout } = useDialogFrame();

    return (
        <YStack padding="$5" gap="$3" onLayout={onContentLayout}>
            <Text ref={titleRef} role="heading" typeRole="sectionTitle">
                {title}
            </Text>
            {children}
        </YStack>
    );
};
