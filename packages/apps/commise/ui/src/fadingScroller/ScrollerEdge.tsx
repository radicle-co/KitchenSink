/**
 * @module @commise/ui/fading-scroller — one edge of the web scroller: a fade to the ground's colour, and over it the
 * ground itself where a line would show less than half. It lies over the content and takes no taps.
 */
import type { CSSProperties, FC } from 'react';

import { kebab } from '../tokens/emit.js';
import { fadeLengthCss, type Edge } from './edges.js';

export interface ScrollerEdgeProps {
    readonly side: 'top' | 'bottom';
    readonly edge: Edge;
}

/**
 * Props → JSX.
 *
 * @pattern Template — two decorative layers from one edge's facts
 *
 * @componentKind render
 */
export const ScrollerEdge: FC<ScrollerEdgeProps> = ({ side, edge }) => {
    const colour = `var(--color-${kebab(edge.ground)})`;
    const at = side === 'top' ? 'top-0' : 'bottom-0';

    return (
        <div aria-hidden="true" data-edge={side} className={`pointer-events-none absolute inset-x-0 ${at}`}>
            <div
                className="absolute inset-x-0 h-[var(--fade)]"
                // The fade starts where the cover ends, or a hard line shows at the cover's end.
                style={{
                    ...({ '--fade': fadeLengthCss(edge.cover) } as CSSProperties),
                    [side]: `${String(edge.cover)}px`,
                    backgroundImage: `linear-gradient(to ${side === 'top' ? 'bottom' : 'top'}, ${colour}, transparent)`,
                }}
            />
            <div
                className={`absolute inset-x-0 ${at}`}
                style={{ backgroundColor: colour, height: `${String(edge.cover)}px` }}
            />
        </div>
    );
};
