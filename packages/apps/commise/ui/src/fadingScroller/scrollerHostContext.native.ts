/**
 * @module @commise/ui/fading-scroller — how the areas and texts inside a native `FadingScroller` find it and tell it
 * where they stand. Outside a scroller there is no host.
 *
 * @pattern Observer — one scroller, any number of areas and texts that report to it
 */
import { createContext } from 'react';

import type { RevealScroller } from '../fieldReveal/measureField.native.js';
import type { AreaSpan } from './edges.js';
import type { LineSpan } from './hiddenSliver.js';

export interface ScrollerHost {
    readonly scroller: RevealScroller | null;
    /** The content's height: when it changes, a view can have moved without a layout of its own. */
    readonly contentHeight: number;
    /** How often any area or text has laid out: a view between two others moves without a layout of its own. */
    readonly layouts: number;
    /** An area or text laid out. Stable. */
    readonly remeasure: () => void;
    /** A text's lines in content coordinates; `null` when it goes. */
    readonly setLines: (id: string, lines: readonly LineSpan[] | null) => void;
    /** An area's box in content coordinates; `null` when it goes. */
    readonly setArea: (id: string, area: AreaSpan | null) => void;
}

export const ScrollerHostContext = createContext<ScrollerHost | null>(null);
