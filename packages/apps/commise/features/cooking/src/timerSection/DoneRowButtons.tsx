/**
 * @module DoneRowButtons — a done row's two buttons, beside the name or on a row under it. The factory nests the one
 * `doneRowForm` decided.
 */
import { Button } from '@commise/ui/button';
import type { FC } from 'react';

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
    <div className="ms-[4px] flex gap-[12px]">
        <Pair {...props} />
    </div>
);

/**
 * On a row under the name, from the row's edge (D198).
 *
 * @componentKind render
 */
export const DoneButtonsUnder: FC<DoneRowButtonsProps> = (props) => (
    <div className="my-[4px] flex basis-full flex-wrap gap-[8px]">
        <Pair {...props} />
    </div>
);
