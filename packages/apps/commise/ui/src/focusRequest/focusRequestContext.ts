/**
 * @module @commise/ui/focus-request — the context a `FocusRequestProvider` fills, and the error a control with a
 * `focusId` gets without one.
 *
 * @pattern Dependency Injection through a React context — the screen provides its store, a control reads it, and
 *     neither imports the other
 */
import { createContext } from 'react';

import type { FocusRequestStore } from './focusRequestStore.js';

/** The screen's store, or `null` outside a provider. */
export const FocusRequestContext = createContext<FocusRequestStore | null>(null);

/** Raised when a control carries a `focusId` with no `FocusRequestProvider` above it: a wiring defect. */
export class FocusRequestProviderMissingError extends Error {
    public constructor() {
        super(
            'A control with a focusId needs a FocusRequestProvider above it; the screen that asks for focus mounts one.',
        );
        this.name = 'FocusRequestProviderMissingError';
        Object.setPrototypeOf(this, FocusRequestProviderMissingError.prototype);
    }
}

/**
 * Whether a value is a {@link FocusRequestProviderMissingError}. Pure.
 *
 * @param error - Anything thrown.
 * @returns `true` for the missing-provider error.
 */
export function isFocusRequestProviderMissingError(error: unknown): error is FocusRequestProviderMissingError {
    return error instanceof FocusRequestProviderMissingError;
}
