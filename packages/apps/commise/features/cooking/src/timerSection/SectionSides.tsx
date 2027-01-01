import type { FC } from 'react';

import { PAGE_CLASS } from '../page/pageLayout.js';
import type { SectionSidesProps } from './sectionProps.js';

/**
 * The side pads of the open section.
 *
 * @componentKind render
 */
export const SectionSides: FC<SectionSidesProps> = ({ children }) => (
    <div className={PAGE_CLASS.openSection}>{children}</div>
);
