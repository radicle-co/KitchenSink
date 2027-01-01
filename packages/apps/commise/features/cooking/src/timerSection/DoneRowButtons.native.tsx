/**
 * @module DoneRowButtons — a done row's two buttons, beside the name or on a row under it. The factory nests the one
 * `doneRowForm` decided.
 */
import { Button } from '@commise/ui/button';
import type { FC } from 'react';
import { XStack } from 'tamagui';

import type { DoneRowButtonsProps } from './sectionProps.js';

/**
 * Add five minutes, and stop.
 *
 * @componentKind render
 */
const Pair: FC<DoneRowButtonsProps> = ({ add, stop }) => (
    <>
        <Button variant="ringingButton" size="mdSnug" accessibilityLabel={add.accessibilityLabel} onPress={add.onPress}>
            {add.label}
        </Button>
        <Button
            variant="onRinging"
            size="mdSnug"
            focusId={stop.focusId}
            accessibilityLabel={stop.accessibilityLabel}
            onPress={stop.onPress}
        >
            {stop.label}
        </Button>
    </>
);

/**
 * Beside the name.
 *
 * @componentKind render
 */
export const DoneButtonsBeside: FC<DoneRowButtonsProps> = (props) => (
    <XStack testID="done-row-buttons" gap={12} marginStart={4}>
        <Pair {...props} />
    </XStack>
);

/**
 * On a row under the name, from the row's edge (D198).
 *
 * @componentKind render
 */
export const DoneButtonsUnder: FC<DoneRowButtonsProps> = (props) => (
    <XStack testID="done-row-buttons" flexBasis="100%" flexWrap="wrap" gap="$2" marginVertical={4}>
        <Pair {...props} />
    </XStack>
);
