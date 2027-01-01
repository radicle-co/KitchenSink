/**
 * @module @commise/ui/fading-scroller — the native scroller's side: it keeps the lines and areas that report to it, and
 * where it rests, and answers what each edge draws.
 *
 * @pattern Mediator — between the scroll view and the areas and texts inside it
 */
import { useCallback, useMemo, useState } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

import { revealScrollerOf, type RevealScroller } from '../fieldReveal/measureField.native.js';
import { edgesOf, type AreaSpan, type Edges, type Resting } from './edges.js';
import type { LineSpan } from './hiddenSliver.js';
import type { ScrollerHost } from './scrollerHostContext.native.js';

interface HeightEvent {
    readonly nativeEvent: { readonly layout: { readonly height: number } };
}

export interface NativeLineRects {
    readonly host: ScrollerHost;
    readonly edges: Edges;
    /** The handlers and ref of the scroll view. */
    readonly attach: (node: object | null) => void;
    readonly onLayout: (event: HeightEvent) => void;
    readonly onContentSizeChange: (width: number, height: number) => void;
    readonly onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
}

/** A map with `id` set to `value`, or without it when `value` is `null`. */
function withEntry<T>(map: ReadonlyMap<string, T>, id: string, value: T | null): ReadonlyMap<string, T> {
    const next = new Map(map);

    if (value === null) {
        next.delete(id);
    } else {
        next.set(id, value);
    }

    return next;
}

/**
 * Host one vertical scroller's areas and texts.
 *
 * @returns The host for the context, what each edge draws, and the scroll view's wiring.
 */
export function useLineRects(): NativeLineRects {
    const [scroller, setScroller] = useState<RevealScroller | null>(null);
    const [resting, setResting] = useState<Resting>({ offset: 0, viewport: 0, content: 0 });
    const [lines, setAllLines] = useState<ReadonlyMap<string, readonly LineSpan[]>>(new Map());
    const [areas, setAreas] = useState<ReadonlyMap<string, AreaSpan>>(new Map());

    const [layouts, setLayouts] = useState(0);
    const remeasure = useCallback((): void => {
        setLayouts((count) => count + 1);
    }, []);
    const attach = useCallback((node: object | null): void => {
        setScroller(revealScrollerOf(node));
    }, []);
    const setLines = useCallback((id: string, value: readonly LineSpan[] | null): void => {
        setAllLines((map) => withEntry(map, id, value));
    }, []);
    const setArea = useCallback((id: string, value: AreaSpan | null): void => {
        setAreas((map) => withEntry(map, id, value));
    }, []);

    const update = (change: Partial<Resting>): void => {
        setResting((current) => {
            const next = { ...current, ...change };
            const same =
                next.offset === current.offset &&
                next.viewport === current.viewport &&
                next.content === current.content;

            return same ? current : next;
        });
    };

    const host = useMemo(
        () => ({ scroller, contentHeight: resting.content, layouts, remeasure, setLines, setArea }),
        [scroller, resting.content, layouts, remeasure, setLines, setArea],
    );

    return {
        host,
        edges: edgesOf(resting, [...lines.values()].flat(), [...areas.values()]),
        attach,
        onLayout: (event) => {
            update({ viewport: event.nativeEvent.layout.height });
        },
        onContentSizeChange: (_width, height) => {
            update({ content: height });
        },
        onScroll: (event) => {
            update({ offset: event.nativeEvent.contentOffset.y });
        },
    };
}
