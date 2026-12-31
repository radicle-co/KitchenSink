/**
 * @module @commise/ui/fading-scroller — a view painted in one of the scroller's grounds (native), by token. One table,
 * for the areas and for the cover at an edge.
 */
import { styled, View } from 'tamagui';

import type { ScrollerGround } from './props.js';

/**
 * Presentational: props → JSX.
 *
 * @pattern Registry — the token of each ground
 *
 * @componentKind render
 */
export const GroundView = styled(View, {
    name: 'ScrollerGroundView',
    variants: {
        ground: {
            paper: { backgroundColor: '$paper' },
            paperRaised: { backgroundColor: '$paperRaised' },
        } as const satisfies Record<ScrollerGround, object>,
    } as const,
});
