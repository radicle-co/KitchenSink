/**
 * @module @commise/features-account/danger/useNearestOnMount — an element shows itself once, at its first layout
 * report, if it is hidden. The erase dialog's error line is mounted by a refused erase, and the cook must see it
 * without a scroll, with the keyboard up or down, upright or sideways. The element sends the reveal host one `nearest`
 * request at its first layout report and releases it on unmount. Later reports and re-renders send nothing more, so a
 * footer that moves around the line does not scroll the dialog a second time.
 *
 * The request waits for the first layout report because of Android's order. Within one batch Android runs the view
 * commands, our scroll among them, before it mounts the new content. A request sent at mount scrolls against the old,
 * shorter content and stops at its end. The layout report reaches JavaScript after the mounts of the same frame, so the
 * host measures the new height. Only a phone proves that native order.
 *
 * It lives here and not in `@commise/ui/field-reveal`: one dialog uses it, and the host's rules are not changed by it.
 *
 * @pattern Command — the `nearest` request, issued from an effect and undone by its release
 */
import { FieldRevealContext } from '@commise/ui/field-reveal';
import { useContext, useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react';
import type { LayoutChangeEvent, View } from 'react-native';

/** What the hook hands the element to spread onto its `View`: its node and its layout handler. */
export interface UseNearestOnMount {
    readonly ref: RefObject<View | null>;
    readonly onLayout: (event: LayoutChangeEvent) => void;
}

/** Releases nothing: what an element with no node to measure hands back. */
const RELEASE_NOTHING = (): void => undefined;

/**
 * Ask the field reveal host to show an element once, at its first layout report, if it is hidden. The host measures the
 * element's native node, which has no declarative form, so the hook keeps the node the element hands back (the
 * `useRevealedField` shape).
 *
 * @returns The `ref` and the `onLayout` to put on the element's `View`.
 * @sideEffect Sends a request to the host's revealer, and releases it.
 */
export function useNearestOnMount(): UseNearestOnMount {
    const node = useRef<View>(null);
    const reveal = useContext(FieldRevealContext);
    const [laidOut, setLaidOut] = useState(false);
    // Reads the node and the host's revealer as they are at the first report; only that report sends a request.
    const request = useEffectEvent((): (() => void) =>
        node.current === null ? RELEASE_NOTHING : reveal({ kind: 'nearest', field: node.current }),
    );

    useEffect(() => (laidOut ? request() : undefined), [laidOut]);

    return { ref: node, onLayout: (_event: LayoutChangeEvent): void => setLaidOut(true) };
}
