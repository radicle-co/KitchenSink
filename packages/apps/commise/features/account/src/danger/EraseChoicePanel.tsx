/**
 * @module @commise/features-account/danger — `EraseChoicePanel` (web): the box around the sentence and the rows.
 */
import { CHIP_REST_FILL_CLASS } from '@commise/ui/surface-tone';
import type { FC } from 'react';

import type { EraseChoiceSurfaceProps } from './model.js';

/**
 * The outer box: nothing to see while `plain`, the quiet panel once `chip`.
 *
 * @componentKind render
 */
export const EraseChoicePanel: FC<EraseChoiceSurfaceProps> = ({ surface, children }) => (
    <div
        className={
            surface === 'chip' ? `flex flex-col gap-3 rounded-lg p-3.5 ${CHIP_REST_FILL_CLASS}` : 'flex flex-col'
        }
    >
        {children}
    </div>
);
