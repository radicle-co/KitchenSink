/**
 * @module The kept store's two seams: the key/value port each app implements, and the exclusion each platform
 * provides (ADR-0094 sections 3 and 6). Types only.
 */

export type WriteOutcome = { readonly ok: true } | { readonly ok: false; readonly error: unknown };

/**
 * One device's key/value storage. Values are strings. `write` never throws: it answers `{ ok: false }`. `read`,
 * `remove` and `keys` MAY throw or reject (blocked web storage throws synchronously): the store reports that once,
 * treats the record as unreadable, keeps the session in memory and writes nothing over what it could not read.
 */
export interface KeptPort {
    read(key: string): Promise<string | null>;
    write(key: string, value: string): Promise<WriteOutcome>;
    remove(key: string): Promise<void>;
    /** Every key starting with `prefix` (a cook's sign-in removes other users' records). */
    keys(prefix: string): Promise<readonly string[]>;
    /** Web only: storage, pageshow (persisted) and visibilitychange (visible). Returns the unsubscribe. */
    subscribeExternal?(onChange: () => void): () => void;
}

/** This tab's place among the open tabs of one cook. */
export interface KeptPresence {
    /** Whether another open tab already held the name when this one joined. */
    readonly heldElsewhere: boolean;
    /** Gives the place up. Closing the tab does the same. */
    readonly leave: () => void;
}

/** The port the kept session store needs: the key/value store, and who else has the app open. */
export interface KeptSessionPort extends KeptPort {
    /**
     * Joins the open tabs under `name`, asking first who holds it, so a tab never counts itself. Resolves once the
     * place is held. A platform with one process answers that nobody else is there.
     */
    joinPresence(name: string): Promise<KeptPresence>;
}

/** Runs `work` exclusively for `name`. */
export type ExclusiveRunner = <T>(name: string, work: () => Promise<T>) => Promise<T>;
