/**
 * @module @commise/ui/dialog-frame — placeholder, replaced by the green step.
 */
import type { FC, ReactNode } from 'react';
import { YStack } from 'tamagui';

import { useDialogFrame } from './dialogFrameContext.native.js';

/** Props for {@link DialogContent}. */
export interface DialogContentProps {
    readonly children: ReactNode;
}

/**
 * @componentKind render
 */
export const DialogContent: FC<DialogContentProps> = ({ children }) => {
    const { title } = useDialogFrame();

    return (
        <YStack padding="$5" gap="$3">
            <h2>{title}</h2>
            {children}
        </YStack>
    );
};
