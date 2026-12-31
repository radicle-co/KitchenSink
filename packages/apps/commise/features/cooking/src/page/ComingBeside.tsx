/**
 * @module page/ComingBeside — the coming steps in their own scroller beside the step (web). The server knows no window,
 * so CSS hides this column wherever `ComingBelow` shows.
 *
 * @pattern Template — a scrolling column around the host's children
 */
import { FadingScroller } from '@commise/ui/fading-scroller';
import type { FC } from 'react';

import { PAGE_CLASS } from './pageLayout.js';
import type { CookingScrollProps } from './pageProps.js';

/**
 * The column beside the step.
 *
 * @componentKind orchestration
 */
export const ComingBeside: FC<CookingScrollProps> = ({ label, children }) => (
    <div className={PAGE_CLASS.beside}>
        <FadingScroller label={label}>{children}</FadingScroller>
    </div>
);
