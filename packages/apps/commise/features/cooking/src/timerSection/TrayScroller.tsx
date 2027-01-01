import { FadingScroller } from '@commise/ui/fading-scroller';
import type { FC } from 'react';

import type { TrayScrollerProps } from './sectionProps.js';

/**
 * The rows of the open section, which scroll.
 *
 * @componentKind render
 */
export const TrayScroller: FC<TrayScrollerProps> = ({ label, children }) => (
    <FadingScroller label={label}>{children}</FadingScroller>
);
