/**
 * @module mobile/notifications — the phone's one timer-alert reconciler (plan 0020, KTD1). Built once for the process,
 * outside the React tree, so it still hears the sign-out that takes the tree down.
 *
 * @pattern Composition root (Singleton) — the reconciler over the phone's adapter, kept store and app state
 */
import { cookingMessages, createAlertPhone, createTimerAlerts } from '@commise/features-cooking/mobile';
import { resolveMessages } from '@commise/i18n';
import { getLocales } from 'expo-localization';
import { AppState } from 'react-native';

import { resolveDeviceLocale } from '../i18n/resolveLocale.js';
import { reportErrorToSentry } from '../observability/sentryErrorReporter.js';
import { nativeKeptSessionStore } from '../storage/keptSessionStore.js';
import { nativeTimerAlertsAsked } from '../storage/timerAlertsAsked.js';

/** The channel's name as Android's settings show it, in the phone's language at the moment of the call. */
const channelName = (): string =>
    resolveMessages(cookingMessages, resolveDeviceLocale(getLocales().at(0)?.regionCode)).alerts.channel;

/** The phone's one adapter: the reconciler sets alerts through it, and the navigator hears its taps. */
export const nativeAlertPhone: ReturnType<typeof createAlertPhone> = createAlertPhone(
    channelName,
    nativeTimerAlertsAsked,
);

export const nativeTimerAlerts: ReturnType<typeof createTimerAlerts> = createTimerAlerts({
    phone: nativeAlertPhone,
    kept: nativeKeptSessionStore,
    appState: {
        current: () => AppState.currentState,
        subscribe: (listener) => {
            const subscription = AppState.addEventListener('change', listener);

            return () => {
                subscription.remove();
            };
        },
    },
    now: () => Date.now(),
    report: reportErrorToSentry,
});
