/**
 * @module @commise/features-account/danger — `EraseChoiceBox` (web): the box that holds the rows, a named group.
 */
import { surfaceToneClass } from '@commise/ui/surface-tone';
import type { FC } from 'react';

import { ERASE_DONATE_HEADING_ID, ERASE_LOCKED_LINE_ID } from './eraseChoiceIds.js';
import type { EraseChoiceSurfaceProps } from './model.js';

/**
 * The inner box: nothing to see while `plain`, a card once `chip`, which the sentence then describes.
 *
 * @componentKind render
 */
export const EraseChoiceBox: FC<EraseChoiceSurfaceProps> = ({ surface, children }) => (
    <div
        role="group"
        aria-labelledby={ERASE_DONATE_HEADING_ID}
        aria-describedby={surface === 'chip' ? ERASE_LOCKED_LINE_ID : undefined}
        className={
            surface === 'chip'
                ? `flex flex-col rounded-md px-[14px] py-1.5 shadow-sm ${surfaceToneClass('paper')}`
                : 'flex flex-col'
        }
    >
        {children}
    </div>
);
