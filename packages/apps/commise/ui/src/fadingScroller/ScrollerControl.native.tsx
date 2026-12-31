/**
 * @module @commise/ui/fading-scroller — a control inside an area of a `FadingScroller` (native). It reports its box as
 * an area does, with no ground, and its texts report no lines.
 */
import { useEffect, useId, useMemo, type FC } from 'react';
import { View } from 'tamagui';

import type { ScrollerControlProps } from './props.js';
import { ScrollerHostContext } from './scrollerHostContext.native.js';
import { useContentPlace } from './useContentPlace.native.js';

const NO_LINES = (): void => undefined;

/**
 * Orchestration: reports its box, and takes its texts out of the lines.
 *
 * @pattern Observer — a subscriber that reports its box to the scroller
 *
 * @componentKind orchestration
 */
export const ScrollerControl: FC<ScrollerControlProps> = ({ children }) => {
    const { host, attach, onLayout, place } = useContentPlace();
    const setArea = host?.setArea;
    const id = useId();
    const quiet = useMemo(() => (host === null ? null : { ...host, setLines: NO_LINES }), [host]);

    useEffect(() => {
        if (setArea === undefined || place === null) {
            return undefined;
        }

        setArea(id, { ...place, ground: null });

        return () => {
            setArea(id, null);
        };
    }, [setArea, id, place]);

    return (
        <View ref={attach} collapsable={false} onLayout={onLayout}>
            <ScrollerHostContext value={quiet}>{children}</ScrollerHostContext>
        </View>
    );
};
