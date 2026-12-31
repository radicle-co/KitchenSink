/**
 * @module page/CookingReading — the part of the cooking page that scrolls (web). Its parent nests one
 * `ScrollerArea` for each ground.
 *
 * @pattern Adapter — the house fading scroller as the page's reading area
 */
import { FadingScroller } from '@commise/ui/fading-scroller';
import type { FC } from 'react';

import type { CookingScrollProps } from './pageProps.js';

/**
 * The reading area.
 *
 * `label` names the scroller. `NowStep` already says "Step 4 of 6", so give this one the region's name ("Step").
 *
 * @componentKind render
 */
export const CookingReading: FC<CookingScrollProps> = ({ label, children }) => (
    <FadingScroller label={label}>{children}</FadingScroller>
);
