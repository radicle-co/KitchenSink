import { ScrollerArea } from '@commise/ui/fading-scroller';
import type { FC } from 'react';

import { PAGE_CLASS } from '../page/pageLayout.js';
import type { TrayRowFrameProps } from './sectionProps.js';

const ABOVE = { 8: 'pt-[8px]', 12: 'pt-[12px]' } as const;

/**
 * The ground and the pads of one row. Each row is an area of the scroller of its own, so an amber row is not inside a
 * white one.
 *
 * @componentKind render
 */
export const TrayRowFrame: FC<TrayRowFrameProps> = ({ ground, above, children }) => (
    <ScrollerArea ground={ground}>
        <div data-row className={`pb-[12px] ${PAGE_CLASS.section} ${ABOVE[above]}`}>
            {children}
        </div>
    </ScrollerArea>
);
