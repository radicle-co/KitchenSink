import type { FC, ReactNode } from 'react';
import { YStack } from 'tamagui';

/**
 * The photo's rounded box, hidden from a screen reader: the name says what it is.
 *
 * @componentKind render
 */
export const ResumeCardPhoto: FC<{ readonly children: ReactNode }> = ({ children }) => (
    <YStack borderRadius="$md" overflow="hidden" aria-hidden>
        {children}
    </YStack>
);
