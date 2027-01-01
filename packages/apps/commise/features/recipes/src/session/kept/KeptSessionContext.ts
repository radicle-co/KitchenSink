'use client';

/**
 * @module How a screen reads and drives the app's one kept cooking-session store (ADR-0094 section 5), which
 * `RecipeServicesTree` puts here.
 *
 * @pattern Observer — `useSyncExternalStore` over the store's `subscribe` and `getSnapshot`
 */
import { createContext, useContext, useSyncExternalStore } from 'react';

import type { KeptDocument } from './keptRecord.js';
import type { KeptSessionStore } from './keptSessionStore.js';

export const KeptSessionContext = createContext<KeptSessionStore | undefined>(undefined);

/** What {@link useKeptSession} gives a screen. */
export interface KeptSessionBinding {
    readonly kept: KeptSessionStore;
    /** The cook's record; `undefined` while it loads and once nobody is signed in. */
    readonly doc: KeptDocument | undefined;
}

/**
 * The kept store and the record it holds now.
 *
 * @returns The store, to dispatch through, and its record.
 * @throws {Error} Outside a `RecipeServicesTree`, where no session would ever clear what was written.
 */
export function useKeptSession(): KeptSessionBinding {
    const kept = useContext(KeptSessionContext);

    if (kept === undefined) {
        throw new Error('useKeptSession needs a RecipeServicesTree above it, mounted in the app root.');
    }

    // The server has no record, so its render and the first client render agree.
    const snapshot = useSyncExternalStore(kept.subscribe, kept.getSnapshot, () => undefined);

    return { kept, doc: snapshot?.status === 'ready' ? snapshot.doc : undefined };
}
