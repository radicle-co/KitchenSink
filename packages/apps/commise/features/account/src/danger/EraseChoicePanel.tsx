/**
 * @module @commise/features-account/danger — `EraseChoicePanel` (web): the box around the sentence and the rows.
 */
import { CHIP_REST_FILL_CLASS } from '@commise/ui/surface-tone';
import type { FC } from 'react';

import type { EraseChoiceSurfaceProps } from './model.js';

/**
 * The outer box: nothing to see while `plain`, the quiet panel once `chip`.
 * The padding is in pixels: padding that grows with the text would leave a recipe title one letter a line.
 *
 * @componentKind render
 */
export const EraseChoicePanel: FC<EraseChoiceSurfaceProps> = ({ surface, children }) => (
    <div
        className={
            surface === 'chip' ? `flex flex-col gap-3 rounded-lg p-[14px] ${CHIP_REST_FILL_CLASS}` : 'flex flex-col'
        }
    >
        {children}
    </div>
);
