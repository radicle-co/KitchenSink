import { createKeptSessionStore, KeptSessionContext } from '@commise/features-recipes/session';
import { useState, type FC, type ReactNode } from 'react';

/** A fresh in-memory kept session per mount, as an app root mounts one; it writes nothing. */
export const KeptScope: FC<{ readonly children: ReactNode }> = ({ children }) => {
    const [kept] = useState(() => {
        const store = createKeptSessionStore({
            port: {
                joinPresence: () => Promise.resolve({ heldElsewhere: false, leave: () => undefined }),
                read: () => Promise.resolve(null),
                write: () => Promise.resolve({ ok: true }),
                remove: () => Promise.resolve(undefined),
                keys: () => Promise.resolve([]),
            },
            exclusiveOf: () => undefined,
            now: () => new Date().toISOString(),
            report: () => undefined,
            warn: () => undefined,
        });
        void store.scope('user_test');

        return store;
    });

    return <KeptSessionContext value={kept}>{children}</KeptSessionContext>;
};
