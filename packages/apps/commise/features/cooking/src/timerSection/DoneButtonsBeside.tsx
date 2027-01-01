/**
 * @module DoneButtonsBeside — a done row's buttons beside the name.
 */
import type { FC } from 'react';

import { DoneButtonPair } from './DoneButtonPair.js';
import type { DoneRowButtonsProps } from './sectionProps.js';

/**
 * Beside the name.
 *
 * @componentKind render
 */
export const DoneButtonsBeside: FC<DoneRowButtonsProps> = (props) => (
    <div className="ms-[4px] flex gap-[12px]">
        <DoneButtonPair {...props} />
    </div>
);
