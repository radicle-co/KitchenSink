/**
 * @module @commise/ui/fading-scroller — a view painted in one of the scroller's grounds (native), by token. One table,
 * for the areas and for the cover at an edge.
 */
import { styled, View } from 'tamagui';

import type { ScrollerGround } from './props.js';

/**
 * The ground's token, one variant for each.
 *
 * @pattern Variant — the token of each ground
 */
export const GroundView = styled(View, {
    name: 'ScrollerGroundView',
    variants: {
        ground: {
            paperRaised: { backgroundColor: '$paperRaised' },
            ringing: { backgroundColor: '$ringing' },
            readingGround: { backgroundColor: '$readingGround' },
            // It ends the content, so it reaches the bottom where the content is short.
            paperCalm: { backgroundColor: '$paperCalm', flexGrow: 1 },
        } as const satisfies Record<ScrollerGround, object>,
    } as const,
});
