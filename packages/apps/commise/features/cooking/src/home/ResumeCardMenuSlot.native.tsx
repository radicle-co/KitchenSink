import type { FC, ReactNode } from 'react';
import { YStack } from 'tamagui';

/**
 * Where the more-actions menu stands: over the photo's end corner.
 *
 * @componentKind render
 */
export const ResumeCardMenuSlot: FC<{ readonly children: ReactNode }> = ({ children }) => (
    <YStack position="absolute" top={14} right={14} zIndex={1}>
        {children}
    </YStack>
);
