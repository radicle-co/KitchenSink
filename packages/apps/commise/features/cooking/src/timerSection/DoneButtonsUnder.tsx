/**
 * @module DoneButtonsUnder — a done row's buttons on a row under the name.
 */
import type { FC } from 'react';

import { DoneButtonPair } from './DoneButtonPair.js';
import type { DoneRowButtonsProps } from './sectionProps.js';

/**
 * On a row under the name, from the row's edge (D198).
 *
 * @componentKind render
 */
export const DoneButtonsUnder: FC<DoneRowButtonsProps> = (props) => (
    <div className="my-[4px] flex basis-full flex-wrap gap-[8px]">
        <DoneButtonPair {...props} />
    </div>
);
