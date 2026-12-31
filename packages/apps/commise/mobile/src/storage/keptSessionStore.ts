/**
 * @module mobile/storage — the phone's kept cooking-session store (ADR-0094 sections 3 and 6), composed over the
 * phone's device storage.
 */
import { createKeptSessionStore } from '@commise/features-recipes/session';

import { reportErrorToSentry } from '../observability/sentryErrorReporter.js';
import { nativeExclusiveRunner, nativeKeptPort } from './deviceStorage.js';

/** The phone's one kept store. A runner always exists here, so `warn` is never called. */
export const nativeKeptSessionStore = createKeptSessionStore({
    // A phone runs the app once, so no other tab is ever there.
    port: {
        ...nativeKeptPort,
        joinPresence: () => Promise.resolve({ heldElsewhere: false, leave: () => undefined }),
    },
    exclusiveOf: () => nativeExclusiveRunner,
    now: () => new Date().toISOString(),
    report: reportErrorToSentry,
    warn: () => undefined,
});
