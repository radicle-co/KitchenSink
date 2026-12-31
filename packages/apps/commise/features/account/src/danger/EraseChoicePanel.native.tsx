/**
 * @module @commise/features-account/danger — `EraseChoicePanel` (native): the box around the sentence and the rows.
 */
import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { EraseChoiceSurfaceProps } from './model.js';

/**
 * The outer box: nothing to see while `plain`, the quiet panel once `chip`. One element in both, so the rows stay.
 *
 * @componentKind render
 */
export const EraseChoicePanel: FC<EraseChoiceSurfaceProps> = ({ surface, children }) => {
    const chip = surface === 'chip';

    return (
        <YStack
            // Kept, or Android draws the view anew at the lock without its corners.
            collapsable={false}
            gap="$3"
            padding={chip ? 14 : 0}
            borderRadius="$lg"
            // The dialog is an overlay surface, so this is the fill a chip rests on there.
            backgroundColor={chip ? '$paperOverlayChipFill' : 'transparent'}
        >
            {children}
        </YStack>
    );
};
