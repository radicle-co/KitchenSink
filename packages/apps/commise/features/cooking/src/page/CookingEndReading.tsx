/**
 * @module page/CookingEndReading — the end page's column and its scroller (web). Nothing stands beside it, so on a
 * desktop its line and ground take the whole width (D202).
 *
 * @pattern Template — a scrolling column around the host's children
 */
import { FadingScroller } from '@commise/ui/fading-scroller';
import type { FC } from 'react';

import { PAGE_CLASS } from './pageLayout.js';
import type { CookingScrollProps } from './pageProps.js';

/**
 * The end page's reading area.
 *
 * @componentKind orchestration
 */
export const CookingEndReading: FC<CookingScrollProps> = ({ label, children }) => (
    <div className={PAGE_CLASS.endReading}>
        <FadingScroller label={label}>
            <div className={PAGE_CLASS.aboveStep}>{children}</div>
        </FadingScroller>
    </div>
);
