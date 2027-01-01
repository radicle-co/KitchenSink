/**
 * @module mobile/storage — this phone's memory that its notification question was shown (plan 0020). It belongs to the
 * phone, not to a cook, so no sign-out and no erasure clears it, and it holds no personal data.
 *
 * @pattern Adapter — the feature's `AlertsAsked` over the phone's storage port.
 */
import type { AlertsAsked } from '@commise/features-cooking/mobile';

import { nativeKeptPort } from './deviceStorage.js';

/** Outside the kept cooking-session store's own prefix, whose keys a sign-out removes. */
const KEY = 'timerAlerts.v1.asked';

export const nativeTimerAlertsAsked: AlertsAsked = {
    wasShown: async () => (await nativeKeptPort.read(KEY)) !== null,
    async markShown() {
        const written = await nativeKeptPort.write(KEY, 'true');

        if (!written.ok) {
            throw written.error;
        }
    },
};
