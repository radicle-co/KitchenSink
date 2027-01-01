import type { FC } from 'react';

import { PAGE_CLASS } from '../page/pageLayout.js';
import type { OpenStripProps } from './sectionProps.js';

/**
 * The top of the open section, with its grab bar.
 *
 * @componentKind render
 */
export const OpenStrip: FC<OpenStripProps> = () => (
    <div aria-hidden className={PAGE_CLASS.openStrip}>
        <span className="block h-[4px] w-[36px] shrink-0 rounded-full bg-line-control" />
    </div>
);
