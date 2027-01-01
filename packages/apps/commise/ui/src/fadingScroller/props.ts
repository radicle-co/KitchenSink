import type { ReactNode } from 'react';

import type { Role } from '../tokens/colors.js';
import type { Edge } from './edges.js';

/** The grounds an area can have, a closed list: each needs its token in `GroundView.native.tsx`. */
export type ScrollerGround = Extract<Role, 'paper' | 'paperRaised'>;

export interface FadingScrollerProps {
    /**
     * One column of `ScrollerArea`s, one after the other and never inside each other, that together hold all the
     * content: an edge outside every area draws nothing, and the cover of a half line spans the whole width.
     */
    readonly children: ReactNode;
    /** The name of the web tab stop. */
    readonly label: string;
}

export interface ScrollerAreaProps {
    readonly children: ReactNode;
    /** The colour role of the ground under the area's content. */
    readonly ground: ScrollerGround;
}

export interface ScrollerEdgeProps {
    /** The edge of the scroller this draws. */
    readonly side: 'top' | 'bottom';
    /** What the edge draws. */
    readonly edge: Edge;
}
