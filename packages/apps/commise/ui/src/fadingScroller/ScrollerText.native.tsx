/**
 * @module @commise/ui/fading-scroller — the design-system `Text` that a `FadingScroller` can read the lines of. Outside
 * a scroller it is a plain `Text`. Text of two styles is one `ScrollerText` with `Text` spans inside. It takes no
 * padding of its own, because React Native gives the lines from inside the padding: the box around it takes it.
 */
import { useComposedRefs } from '@radix-ui/react-compose-refs';
import { useEffect, useId, useState, type ComponentProps, type FC, type Ref } from 'react';

import type { LayoutChangeEvent, Text as NativeText, TextLayoutEvent } from 'react-native';

import { Text } from '../text/Text.native.js';
import type { LineSpan } from './hiddenSliver.js';
import { useContentPlace } from './useContentPlace.native.js';

export type ScrollerTextProps = Omit<ComponentProps<typeof Text>, 'onLayout' | 'onTextLayout' | 'ref'> & {
    readonly ref?: Ref<NativeText>;
    readonly onLayout?: (event: LayoutChangeEvent) => void;
    readonly onTextLayout?: (event: TextLayoutEvent) => void;
};

/**
 * Draws the text, and reports its lines.
 *
 * @pattern Decorator — the design-system Text, reporting its lines
 *
 * @componentKind render
 */
export const ScrollerText: FC<ScrollerTextProps> = ({ ref, onLayout, onTextLayout, ...props }) => {
    const { host, attach, onLayout: measure, place } = useContentPlace();
    const [lines, setLines] = useState<readonly LineSpan[]>([]);
    const setHostLines = host?.setLines;
    const id = useId();
    const composed = useComposedRefs(ref, attach);

    useEffect(() => {
        if (setHostLines === undefined || place === null) {
            return undefined;
        }

        setHostLines(
            id,
            lines.map(({ top, bottom }) => ({ top: place.top + top, bottom: place.top + bottom })),
        );

        return () => {
            setHostLines(id, null);
        };
    }, [setHostLines, id, place, lines]);

    return (
        <Text
            {...props}
            ref={composed}
            onLayout={(event: LayoutChangeEvent) => {
                onLayout?.(event);
                measure();
            }}
            // React Native gives each line's box from the text's own top (`FontMetricsUtil.kt`,
            // `RCTTextLayoutManager.mm`), so a scroll does not move it.
            onTextLayout={(event: TextLayoutEvent) => {
                onTextLayout?.(event);
                setLines(event.nativeEvent.lines.map(({ y, height }) => ({ top: y, bottom: y + height })));
            }}
        />
    );
};
