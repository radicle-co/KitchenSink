/**
 * @module @commise/features-account/danger/useNearestOnMount — an element shows itself once, when it mounts, if it is
 * hidden. The erase dialog's error line is mounted by a refused erase, and the cook must see it without a scroll, with
 * the keyboard up or down, upright or sideways. The element sends the reveal host one `nearest` request on mount and
 * releases it on unmount. A re-render sends nothing more, so a footer that moves around the line does not scroll the
 * dialog a second time.
 *
 * It lives here and not in `@commise/ui/field-reveal`: one dialog uses it, and the host's rules are not changed by it.
 *
 * @pattern Command — the `nearest` request, issued from an effect and undone by its release
 */
import { FieldRevealContext } from '@commise/ui/field-reveal';
import { useContext, useEffect, useEffectEvent, useRef, type RefObject } from 'react';
import type { LayoutChangeEvent, View } from 'react-native';

/** What the hook hands the element: its node and its layout handler. */
export interface UseNearestOnMount {
    readonly ref: RefObject<View | null>;
    readonly onLayout: (event: LayoutChangeEvent) => void;
}

/** Releases nothing: what an element with no node to measure hands back. */
const RELEASE_NOTHING = (): void => undefined;

/**
 * Ask the field reveal host to show an element once, when it mounts, if it is hidden. The host measures the element's
 * native node, which has no declarative form, so the hook keeps the node the element hands back (the
 * `useRevealedField` shape).
 *
 * @returns The `ref` and the `onLayout` to put on the element's `View`.
 * @sideEffect Sends a request to the host's revealer, and releases it.
 */
export function useNearestOnMount(): UseNearestOnMount {
    const node = useRef<View>(null);
    const reveal = useContext(FieldRevealContext);
    // Reads the node and the host's revealer as they are on mount; only the mount sends a request.
    const request = useEffectEvent((): (() => void) =>
        node.current === null ? RELEASE_NOTHING : reveal({ kind: 'nearest', field: node.current }),
    );

    useEffect(() => request(), []);

    return { ref: node, onLayout: (_event: LayoutChangeEvent): void => undefined };
}
