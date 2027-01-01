/**
 * @module @commise/ui/fading-scroller — an area of a `FadingScroller` with its own ground (web). It paints, and names its
 * ground on the element for the scroller to read.
 */
import type { FC } from 'react';

import { kebab } from '../tokens/emit.js';
import type { ScrollerAreaProps } from './props.js';

/**
 * Props → JSX.
 *
 * @pattern Template — a painted box around the host's children
 *
 * @componentKind render
 */
export const ScrollerArea: FC<ScrollerAreaProps> = ({ children, ground }) => (
    <div
        data-ground={ground}
        // The calm ground ends the content, so it reaches the bottom where the content is short.
        className={ground === 'paperCalm' ? 'grow' : undefined}
        style={{ backgroundColor: `var(--color-${kebab(ground)})` }}
    >
        {children}
    </div>
);
