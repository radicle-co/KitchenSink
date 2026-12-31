/**
 * @module page/CookingReading — the part of the cooking page that scrolls (native). Its parent nests one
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
 * @componentKind render
 */
export const CookingReading: FC<CookingScrollProps> = ({ label, children }) => (
    <FadingScroller label={label}>{children}</FadingScroller>
);
