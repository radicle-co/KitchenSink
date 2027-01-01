/**
 * @module @commise/ui/fading-scroller — one edge of the native scroller: a fade to the ground's colour, and over it the
 * ground itself where a line would show less than half. It lies over the content and takes no taps.
 */
import type { FC } from 'react';
import { View } from 'tamagui';

import { cappedFontScale } from '../text/fontScaleCap.js';
import { ROOT_FONT_PX } from '../text/scaledType.js';
import { useTextScale } from '../text/useTextScale.native.js';
import { fadeLength } from './edges.js';
import { GroundView } from './GroundView.native.js';
import type { ScrollerEdgeProps } from './props.js';

/**
 * Props → JSX.
 *
 * @pattern Template — two decorative layers from one edge's facts
 *
 * @componentKind render
 */
export const ScrollerEdge: FC<ScrollerEdgeProps> = ({ side, edge }) => {
    const fade = fadeLength(edge.cover, ROOT_FONT_PX * cappedFontScale(useTextScale()));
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
