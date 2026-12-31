/**
 * @module @commise/ui/screen-reader-focus — how the app moves the screen-reader cursor inside a page (React Native only):
 * the cursor moves, then the scroller around the node keeps it above the snackbar (plan 0014, #642, WCAG 2.4.11).
 * Outside a scroller host only the cursor moves.
 *
 * ⚠️ It holds one ref, sanctioned in `patternRegister.test.ts`'s `REF_MODULES`: the sent request's release.
 *
 * @pattern Facade — one move over {@link moveScreenReaderFocus} and the host's `clear` request
 */
import { useCallback, useContext, useEffect, useRef } from 'react';

import { FieldRevealContext, type RevealTarget } from '../fieldReveal/fieldRevealContext.js';
import { moveScreenReaderFocus, type FocusableNode } from './moveScreenReaderFocus.native.js';

/**
 * The move for one sender.
 *
 * @returns A function that moves the cursor onto a node; nothing happens with no node.
 * @sideEffect Sends the accessibility event and the request; the request ends when the sender unmounts.
 */
export function useMoveFocus(): (node: FocusableNode | null | undefined) => void {
    const reveal = useContext(FieldRevealContext);
    const release = useRef((): void => undefined);

    useEffect(
        () => () => {
            release.current();
        },
        [],
    );

    return useCallback(
        (node) => {
            moveScreenReaderFocus(node);

            if (node !== null && node !== undefined) {
                // As `moveScreenReaderFocus`'s cast: on a device the node is the host instance, which measures.
                release.current = reveal({ kind: 'clear', field: node as unknown as RevealTarget });
            }
        },
        [reveal],
    );
}
