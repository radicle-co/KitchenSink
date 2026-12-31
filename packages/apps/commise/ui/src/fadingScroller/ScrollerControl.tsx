/**
 * @module @commise/ui/fading-scroller — a control inside an area of a `FadingScroller` (web): an edge that lies inside
 * its box draws no fade and no cover (D189), and its text is not a line.
 */
import type { FC } from 'react';

import type { ScrollerControlProps } from './props.js';

/**
 * Presentational: props → JSX.
 *
 * @pattern Template — a named box around the host's control
 *
 * @componentKind orchestration
 */
export const ScrollerControl: FC<ScrollerControlProps> = ({ children }) => <div data-control="">{children}</div>;
