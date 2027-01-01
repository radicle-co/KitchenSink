import type { FC } from 'react';

import type { GrabBarProps } from './sectionProps.js';

const FILL = { lineControl: 'bg-line-control', onRinging: 'bg-on-ringing' } as const;

/**
 * The 36 by 4 bar that says the section can be pulled.
 *
 * @componentKind render
 */
export const GrabBar: FC<GrabBarProps> = ({ fill }) => (
    <span aria-hidden className={`mx-auto block h-[4px] w-[36px] rounded-full ${FILL[fill]}`} />
);
