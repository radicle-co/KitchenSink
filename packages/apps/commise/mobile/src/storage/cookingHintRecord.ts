/**
 * @module mobile/storage — the phone's cooking hint record over the port the kept cooking-session store uses.
 *
 * @pattern Adapter — the feature's record bound to the phone's port and reporter.
 */
import { createCookingHintRecord, type CookingHintRecord } from '@commise/features-cooking/mobile';

import { reportErrorToSentry } from '../observability/sentryErrorReporter.js';
import { nativeKeptPort } from './deviceStorage.js';

/** The phone's one cooking hint record. */
export const nativeCookingHintRecord: CookingHintRecord = createCookingHintRecord({
    port: nativeKeptPort,
    report: reportErrorToSentry,
});
