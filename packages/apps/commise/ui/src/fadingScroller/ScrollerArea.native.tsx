/**
 * @module @commise/ui/fading-scroller — an area of a `FadingScroller` with its own ground (native). It paints, and
 * tells the scroller where it stands, so that an edge over it takes its colour. Outside a scroller it only paints.
 *
 * @pattern Observer — a subscriber that reports its box to the scroller
 *
 * @componentKind orchestration
 */
import { useEffect, useId, type FC } from 'react';
import { View } from 'tamagui';

import type { ScrollerAreaProps } from './props.js';
import { useContentPlace } from './useContentPlace.native.js';

export const ScrollerArea: FC<ScrollerAreaProps> = ({ children, ground }) => {
    const { host, attach, onLayout, place } = useContentPlace();
    const setArea = host?.setArea;
    const id = useId();

    useEffect(() => {
        if (setArea === undefined || place === null) {
            return undefined;
        }

        setArea(id, { ...place, ground });

        return () => setArea(id, null);
    }, [setArea, id, place, ground]);

    return (
        <View ref={attach} collapsable={false} onLayout={onLayout} backgroundColor={`$${ground}`}>
            {children}
        </View>
    );
};
