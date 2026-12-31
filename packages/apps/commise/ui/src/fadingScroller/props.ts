import type { ReactNode } from 'react';

import type { Role } from '../tokens/colors.js';

export interface FadingScrollerProps {
    readonly children: ReactNode;
    /** The name of the web tab stop. */
    readonly label: string;
}

export interface ScrollerAreaProps {
    readonly children: ReactNode;
    /** The colour role of the ground under the area's content. */
    readonly ground: Role;
}
