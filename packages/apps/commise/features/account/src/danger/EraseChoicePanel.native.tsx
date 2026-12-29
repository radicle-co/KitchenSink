/**
 * @module @commise/features-account/danger — `EraseChoicePanel` (native): the box around the sentence and the rows.
 */
import { useSurfaceTone } from '@commise/ui/surface-tone-scope';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { EraseChoiceSurfaceProps } from './model.js';

/**
 * The outer box: nothing to see while `plain`, the quiet panel once `chip`. One element in both, so the rows stay.
 *
 * @componentKind render
 */
export const EraseChoicePanel: FC<EraseChoiceSurfaceProps> = ({ surface, children }) => {
    const tone = useSurfaceTone();
    const chip = surface === 'chip';

    return (
        <YStack
            gap="$3"
            padding={chip ? 14 : 0}
            borderRadius={chip ? '$lg' : 0}
            backgroundColor={chip ? `$${tone}ChipFill` : 'transparent'}
        >
            {children}
        </YStack>
    );
};
