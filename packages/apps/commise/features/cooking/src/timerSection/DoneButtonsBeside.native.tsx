/**
 * @module DoneButtonsBeside.native — a done row's buttons beside the name.
 */
import type { FC } from 'react';
import { XStack } from 'tamagui';

import { DoneButtonPair } from './DoneButtonPair.native.js';
import type { DoneRowButtonsProps } from './sectionProps.js';

/**
 * Beside the name.
 *
 * @componentKind render
 */
export const DoneButtonsBeside: FC<DoneRowButtonsProps> = (props) => (
    <XStack testID="done-row-buttons" gap={12} marginStart={4}>
        <DoneButtonPair {...props} />
    </XStack>
);
