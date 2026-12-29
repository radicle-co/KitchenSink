/**
 * @module @commise/features-account/danger — `EraseChoiceBox` (native): the box that holds the rows.
 */
import { Elevated } from '@commise/ui/elevation';
import type { FC } from 'react';

import type { EraseChoiceSurfaceProps } from './model.js';

/**
 * The inner box: nothing to see while `plain`, a card once `chip`. One element in both, so the rows stay.
 *
 * @componentKind render
 */
export const EraseChoiceBox: FC<EraseChoiceSurfaceProps> = ({ surface, children }) => {
    const chip = surface === 'chip';

    return (
        <Elevated
            gap="$3"
            paddingVertical={chip ? 6 : 0}
            paddingHorizontal={chip ? 14 : 0}
            borderRadius={chip ? '$md' : 0}
            backgroundColor={chip ? '$paper' : 'transparent'}
            {...(chip ? { level: 'sm' as const } : {})}
        >
            {children}
        </Elevated>
    );
};
