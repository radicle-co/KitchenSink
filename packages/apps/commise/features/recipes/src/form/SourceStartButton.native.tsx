/**
 * @module @commise/features-recipes/form — `SourceStartButton` (native): a ghost button hugging its label at the start of
 * the column, for the Source row's commands.
 */
import { Button } from '@commise/ui/button';
import type { FC } from 'react';
import { YStack } from 'tamagui';

/** Props for `SourceStartButton`. */
export interface SourceStartButtonProps {
    readonly label: string;
    readonly onPress: () => void;
}

/**
 * A ghost button at the start of the column.
 *
 * @componentKind render
 */
export const SourceStartButton: FC<SourceStartButtonProps> = ({ label, onPress }) => (
    <YStack alignItems="flex-start">
        <Button variant="ghost" onPress={onPress}>
            {label}
        </Button>
    </YStack>
);
