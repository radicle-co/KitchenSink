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
import { FieldRevealContext, type RevealTarget } from '@commise/ui/field-reveal';
import { useContext, useEffect, useEffectEvent, type RefObject } from 'react';

/** Releases nothing: what an element with no node to measure hands back. */
const RELEASE_NOTHING = (): void => undefined;

/**
 * Ask the field reveal host to show this element once, when it mounts, if it is hidden.
 *
 * @param node - The element's node, read when it mounts.
 * @sideEffect Sends a request to the host's revealer, and releases it.
 */
export function useNearestOnMount(node: RefObject<RevealTarget | null>): void {
    const reveal = useContext(FieldRevealContext);
    // Reads the node and the host's revealer as they are on mount; only the mount sends a request.
    const request = useEffectEvent((): (() => void) =>
        node.current === null ? RELEASE_NOTHING : reveal({ kind: 'nearest', field: node.current }),
    );

    useEffect(() => request(), []);
}
