/**
 * @module @commise/ui/screen-reader-focus — how the app moves the screen-reader cursor inside a page (React Native only):
 * the cursor moves, then the scroller around the node keeps it above the snackbar (plan 0014, #642, WCAG 2.4.11).
 * Outside a scroller host only the cursor moves.
 *
 * @pattern Facade — one move over {@link moveScreenReaderFocus} and the host's `clear` request
 */
import { useCallback, useContext, useEffect, useState } from 'react';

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
    const [sent] = useState(() => {
        let release = (): void => undefined;

        return {
            hold: (next: () => void): void => {
                release = next;
            },
            release: (): void => release(),
        };
    });

    useEffect(() => () => sent.release(), [sent]);

    return useCallback(
        (node) => {
            moveScreenReaderFocus(node);

            if (node !== null && node !== undefined) {
                // As `moveScreenReaderFocus`'s cast: on a device the node is the host instance, which measures.
                sent.hold(reveal({ kind: 'clear', field: node as unknown as RevealTarget }));
            }
        },
        [reveal, sent],
    );
}
