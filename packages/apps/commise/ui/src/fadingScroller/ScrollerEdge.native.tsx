/**
 * @module @commise/ui/fading-scroller — one edge of the native scroller: a fade to the ground's colour, and over it the
 * ground itself where a line would show less than half. It lies over the content and takes no taps.
 */
import type { FC } from 'react';
import { View } from 'tamagui';

import { useTextScale } from '../text/useTextScale.native.js';
import { GroundView } from './GroundView.native.js';
import type { ScrollerEdgeProps } from './ScrollerEdge.js';

/** The fade's length (spec section 4): 28, or 1.25rem at the cook's text size if that is more. */
const fadeHeight = (textScale: number): number => Math.max(28, 20 * textScale);

/**
 * Presentational: props → JSX.
 *
 * @pattern Template — two decorative layers from one edge's facts
 *
 * @componentKind render
 */
export const ScrollerEdge: FC<ScrollerEdgeProps> = ({ side, edge }) => {
    const fade = fadeHeight(useTextScale());
    const at = side === 'top' ? { top: 0 } : { bottom: 0 };

    return (
        <View aria-hidden pointerEvents="none" position="absolute" left={0} right={0} {...at}>
            {/* The role comes first: iOS takes the tint of `transparent` only from a colour before it. */}
            <View
                position="absolute"
                left={0}
                right={0}
                height={fade}
                backgroundImage={`linear-gradient(to ${side === 'top' ? 'bottom' : 'top'}, $${edge.ground}, transparent)`}
                // The fade starts where the cover ends, or a hard line shows at the cover's end.
                {...(side === 'top' ? { top: edge.cover } : { bottom: edge.cover })}
            />
            <GroundView position="absolute" left={0} right={0} height={edge.cover} ground={edge.ground} {...at} />
        </View>
    );
};
