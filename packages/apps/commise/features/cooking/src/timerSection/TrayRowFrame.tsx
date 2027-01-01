import type { FC } from 'react';

import { PAGE_CLASS } from '../page/pageLayout.js';
import type { TrayRowFrameProps } from './sectionProps.js';

const ABOVE = { 8: 'pt-[8px]', 12: 'pt-[12px]' } as const;

/**
 * The pads of one row.
 *
 * @componentKind render
 */
export const TrayRowFrame: FC<TrayRowFrameProps> = ({ above, children }) => (
    <div className={`pb-[12px] ${PAGE_CLASS.openSection} ${ABOVE[above]}`}>{children}</div>
);
