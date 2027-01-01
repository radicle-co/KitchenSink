/**
 * @module DoneButtonPair.native — a done row's two buttons.
 */
import { Button } from '@commise/ui/button';
import type { FC } from 'react';

import type { DoneRowButtonsProps } from './sectionProps.js';

/**
 * Add five minutes, and stop.
 *
 * @componentKind render
 */
export const DoneButtonPair: FC<DoneRowButtonsProps> = ({ add, stop }) => (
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
