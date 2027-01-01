import { Icon } from '@commise/ui/icon';
import type { FC } from 'react';
import { YStack } from 'tamagui';

/**
 * The bell on the amber: a dark circle with the glyph in it.
 *
 * @componentKind render
 */
export const RingingBell: FC = () => (
    <YStack
        width={48}
        height={48}
        borderRadius="$full"
        alignItems="center"
        justifyContent="center"
        backgroundColor="$onRinging"
    >
        <Icon name="bell" tone="onRingingFill" />
    </YStack>
);
