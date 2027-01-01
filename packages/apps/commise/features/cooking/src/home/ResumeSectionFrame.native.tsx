import { Text } from '@commise/ui/text';
import type { FC, ReactNode } from 'react';
import { YStack } from 'tamagui';

/**
 * @componentKind render
 */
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
