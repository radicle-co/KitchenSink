import type { FC } from 'react';

import { PAGE_CLASS } from '../page/pageLayout.js';
import type { GrabBarProps } from './sectionProps.js';

const FILL = { lineControl: 'bg-line-control', onRinging: 'bg-on-ringing' } as const;

/**
 * The 36 by 4 bar that says the section can be pulled. The desktop layout has none.
 *
 * @componentKind render
 */
export const GrabBar: FC<GrabBarProps> = ({ fill }) => (
    <span
        aria-hidden
        className={`mx-auto block h-[4px] w-[36px] rounded-full min-[1024px]:min-[62rem]:hidden ${PAGE_CLASS.grip} ${FILL[fill]}`}
    />
);
