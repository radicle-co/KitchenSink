/**
 * @module DoneButtonsUnder.native — a done row's buttons on a row under the name.
 */
import type { FC } from 'react';
import { XStack } from 'tamagui';

import { DoneButtonPair } from './DoneButtonPair.native.js';
import type { DoneRowButtonsProps } from './sectionProps.js';

/**
 * On a row under the name, from the row's edge (D198).
 *
 * @componentKind render
 */
export const DoneButtonsUnder: FC<DoneRowButtonsProps> = (props) => (
    <XStack testID="done-row-buttons" flexBasis="100%" flexWrap="wrap" gap="$2" marginVertical={4}>
        <DoneButtonPair {...props} />
    </XStack>
);
