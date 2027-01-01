/**
 * @module home/ResumeSectionParts — the native frame of Home's section of open dishes, and its offline note.
 *
 * @pattern Compound Component — the strip nests in the frame as a plain child
 */
import { Text } from '@commise/ui/text';
import type { FC, ReactNode } from 'react';
import { YStack } from 'tamagui';

/** @componentKind render */
export const ResumeSectionFrame: FC<{ readonly title: string; readonly children: ReactNode }> = ({
    title,
    children,
}) => (
    <YStack gap="$4">
        <Text typeRole="sectionTitle" role="heading">
            {title}
        </Text>
        {children}
    </YStack>
);

/** @componentKind render */
export const ResumeOfflineNote: FC<{ readonly message: string }> = ({ message }) => (
    <YStack backgroundColor="$surfaceMuted" borderRadius={14} paddingHorizontal="$4" paddingVertical="$3">
        <Text typeRole="meta" accessibilityLiveRegion="polite">
            {message}
        </Text>
    </YStack>
);
