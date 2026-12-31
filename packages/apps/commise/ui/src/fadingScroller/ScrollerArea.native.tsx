/**
 * @module @commise/ui/fading-scroller — an area of a `FadingScroller` with its own ground (native). It paints, and
 * tells the scroller where it stands, so that an edge over it takes its colour. Outside a scroller it only paints.
 */
import { useEffect, useId, type FC } from 'react';

import { GroundView } from './GroundView.native.js';
import type { ScrollerAreaProps } from './props.js';
import { useContentPlace } from './useContentPlace.native.js';

/**
 * Paints, and reports its box.
 *
 * @pattern Observer — a subscriber that reports its box to the scroller
 *
 * @componentKind render
 */
export const ScrollerArea: FC<ScrollerAreaProps> = ({ children, ground }) => {
    const { host, attach, onLayout, place } = useContentPlace();
    const setArea = host?.setArea;
    const id = useId();

    useEffect(() => {
        if (setArea === undefined || place === null) {
            return undefined;
        }

        setArea(id, { ...place, ground });

        return () => {
            setArea(id, null);
        };
    }, [setArea, id, place, ground]);

    return (
        <GroundView ref={attach} collapsable={false} onLayout={onLayout} ground={ground}>
            {children}
        </GroundView>
    );
};
