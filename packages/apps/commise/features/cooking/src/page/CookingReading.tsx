/**
 * @module page/CookingReading — the step's column and its scroller (web). CSS gives the column its width.
 *
 * @pattern Template — a scrolling column around the host's children
 */
import { FadingScroller } from '@commise/ui/fading-scroller';
import type { FC } from 'react';

import { PAGE_CLASS } from './pageLayout.js';
import type { CookingScrollProps } from './pageProps.js';

/**
 * The reading area.
 *
 * @componentKind orchestration
 */
export const CookingReading: FC<CookingScrollProps> = ({ label, children }) => (
    <div className={PAGE_CLASS.reading}>
        <FadingScroller label={label}>
            <div className={PAGE_CLASS.aboveStep}>{children}</div>
        </FadingScroller>
    </div>
);
