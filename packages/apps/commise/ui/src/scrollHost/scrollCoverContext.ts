/**
 * @module @commise/ui/scroll-host — what a native `ScrollHost` hands the {@link ScrollEnd} at the end of its scroller's
 * content (plan 0014, #642).
 *
 * @pattern Dependency Injection through a React context — the host publishes its end, `ScrollEnd` draws it
 */
import { createContext } from 'react';

import type { RevealSpacerProps } from '../fieldReveal/RevealSpacer.native.js';

/** The end of one host's scroller. */
export interface ScrollCover {
    /** The room made for the snackbar, dp. */
    readonly room: number;
    /** The field reveal's blank space; `null` while no reveal needs it. */
    readonly spacer: RevealSpacerProps | null;
    /**
     * Says the scroller has an end. The host answers field reveals only while it has one, because without it there is
     * nowhere to add space.
     *
     * @returns The leave.
     */
    readonly join: () => () => void;
}

/** The nearest host's end; `null` outside one, and on web. */
export const ScrollCoverContext = createContext<ScrollCover | null>(null);
