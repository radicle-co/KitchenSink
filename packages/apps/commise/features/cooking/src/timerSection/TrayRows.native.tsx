import { FadingScroller } from '@commise/ui/fading-scroller';
import type { FC } from 'react';

import type { TrayRowsProps } from './sectionProps.js';

/**
 * The rows of the open section, which scroll.
 *
 * @componentKind render
 */
export const TrayRows: FC<TrayRowsProps> = ({ label, children }) => (
    <FadingScroller label={label}>{children}</FadingScroller>
);
