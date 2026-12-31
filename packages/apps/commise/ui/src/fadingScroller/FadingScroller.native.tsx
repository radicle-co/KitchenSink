/**
 * @module @commise/ui/fading-scroller — the native vertical scroller: an edge fades while more content lies past it,
 * and no line of a `ScrollerText` shows less than half. Both are layers over the content, in the colour of the
 * `ScrollerArea` under that edge.
 */
import type { FC } from 'react';
import { ScrollView, View } from 'tamagui';

import type { FadingScrollerProps } from './props.js';
import { ScrollerEdge } from './ScrollerEdge.native.js';
import { ScrollerHostContext } from './scrollerHostContext.native.js';
import { useLineRects } from './useLineRects.native.js';

// The label names the web tab stop; a phone has none, and a label on the scroll view would hide its content.
/**
 * Orchestration: follows the scroller and places its two edges.
 *
 * @pattern Template — a fading frame around the host's children
 *
 * @componentKind orchestration
 */
export const FadingScroller: FC<FadingScrollerProps> = ({ children }) => {
    const { host, edges, attach, onLayout, onContentSizeChange, onScroll } = useLineRects();

    return (
        <View flex={1} minHeight={0} position="relative">
            <ScrollView
                ref={attach}
                flex={1}
                contentContainerStyle={{ flexGrow: 1 }}
                scrollEventThrottle={16}
                keyboardShouldPersistTaps="handled"
                onLayout={onLayout}
                onContentSizeChange={onContentSizeChange}
                onScroll={onScroll}
            >
                <ScrollerHostContext value={host}>{children}</ScrollerHostContext>
            </ScrollView>
            {edges.top === null ? null : <ScrollerEdge side="top" edge={edges.top} />}
            {edges.bottom === null ? null : <ScrollerEdge side="bottom" edge={edges.bottom} />}
        </View>
    );
};
