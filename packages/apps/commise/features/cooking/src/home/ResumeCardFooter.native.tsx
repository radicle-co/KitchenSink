import type { FC, ReactNode } from 'react';
import { YStack } from 'tamagui';

/**
 * The card's action row, held at its foot.
 *
 * @componentKind render
 */
export const ResumeCardFooter: FC<{ readonly children: ReactNode }> = ({ children }) => (
    <YStack marginHorizontal={10} marginTop="auto" paddingTop={16} alignItems="stretch">
        {children}
    </YStack>
);
