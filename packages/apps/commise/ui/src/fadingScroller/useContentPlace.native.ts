/**
 * @module @commise/ui/fading-scroller — where one view stands in its scroller's content. `onLayout` answers only for
 * the parent, so the view is measured against the scroll view (`measureField`), again after each layout of any area or
 * text in the scroller and each change of the content's height.
 *
 * @pattern Adapter over React Native's layout measurement
 */
import { useCallback, useContext, useEffect, useState } from 'react';

import { measureField } from '../fieldReveal/measureField.native.js';
import type { RevealTarget } from '../fieldReveal/fieldRevealContext.js';
import type { LineSpan } from './hiddenSliver.js';
import { ScrollerHostContext, type ScrollerHost } from './scrollerHostContext.native.js';

export interface ContentPlace {
    readonly host: ScrollerHost | null;
    /** For the view's `ref`. Stable. */
    readonly attach: (node: unknown) => void;
    /** For the view's `onLayout`. Stable. */
    readonly onLayout: () => void;
    readonly place: LineSpan | null;
}

function isMeasurable(node: unknown): node is RevealTarget {
    return typeof node === 'object' && node !== null && 'measureLayout' in node;
}

/**
 * Follow one view's place.
 *
 * @returns The wiring for the view, and its place once measured.
 */
export function useContentPlace(): ContentPlace {
    const host = useContext(ScrollerHostContext);
    const [node, setNode] = useState<RevealTarget | null>(null);
    const [place, setPlace] = useState<LineSpan | null>(null);
    const scroller = host?.scroller ?? null;
    const contentHeight = host?.contentHeight;
    const layouts = host?.layouts;
    const remeasure = host?.remeasure;

    const attach = useCallback((element: unknown): void => {
        setNode(isMeasurable(element) ? element : null);
    }, []);
    const onLayout = useCallback((): void => {
        remeasure?.();
    }, [remeasure]);

    useEffect(() => {
        if (node === null || scroller === null) {
            return undefined;
        }

        // A later measure replaces this one: its late answer is dropped.
        let stale = false;

        void measureField(node, scroller).then((measured) => {
            if (!stale && measured !== null) {
                const top = measured.top + measured.offset;
                const bottom = top + measured.height;

                setPlace((current) => (current?.top === top && current.bottom === bottom ? current : { top, bottom }));
            }

            return measured;
        });

        return () => {
            stale = true;
        };
    }, [node, scroller, contentHeight, layouts]);

    return { host, attach, onLayout, place };
}
