import type { ReactNode } from 'react';

import type { Role } from '../tokens/colors.js';

/** The grounds an area can have, a closed list: each needs its token in `GroundView.native.tsx`. */
export type ScrollerGround = Extract<Role, 'paperRaised' | 'readingGround' | 'paperCalm' | 'ringing'>;

/** One edge: the ground it takes its colour from, and the px of it to cover whole. */
export interface Edge {
    readonly ground: ScrollerGround;
    readonly cover: number;
}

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

export interface ScrollerControlProps {
    /** A control that stands in an area: an edge that lies inside its box draws nothing (D189). */
    readonly children: ReactNode;
}

export interface ScrollerEdgeProps {
    /** The edge of the scroller this draws. */
    readonly side: 'top' | 'bottom';
    /** What the edge draws. */
    readonly edge: Edge;
}
