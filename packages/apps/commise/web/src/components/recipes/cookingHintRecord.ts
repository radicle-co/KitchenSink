/**
 * @module @commise/web — the browser's cooking hint record over the port the kept cooking-session store uses.
 *
 * @pattern Adapter — the feature's record bound to the browser's port and reporter.
 */
import { createCookingHintRecord, type CookingHintRecord } from '@commise/features-cooking/web';

import { webKeptPort } from '@/components/recipes/keptSessionStore';
import { reportErrorToSentry } from '@/lib/sentryErrorReporter';

/** The browser's one cooking hint record. */
export const webCookingHintRecord: CookingHintRecord = createCookingHintRecord({
    port: webKeptPort,
    report: reportErrorToSentry,
});
