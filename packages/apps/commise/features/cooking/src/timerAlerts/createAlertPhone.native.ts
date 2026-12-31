/**
 * @module createAlertPhone — the phone's notifications over `expo-notifications` (plan 0020, KTD10). The one file that
 * imports the library. It sets no notification handler, so nothing shows while the app is in front.
 *
 * @pattern Ports and Adapters — the adapter of `AlertPhone`
 */
import {
    addNotificationReceivedListener,
    addNotificationResponseReceivedListener,
    AndroidImportance,
    cancelAllScheduledNotificationsAsync,
    cancelScheduledNotificationAsync,
    clearLastNotificationResponse,
    dismissAllNotificationsAsync,
    getAllScheduledNotificationsAsync,
    getLastNotificationResponse,
    getNotificationChannelAsync,
    getPermissionsAsync,
    requestPermissionsAsync,
    SchedulableTriggerInputTypes,
    scheduleNotificationAsync,
    setNotificationChannelAsync,
    type NotificationResponse,
} from 'expo-notifications';
import { Linking } from 'react-native';
import { z } from 'zod';

import type { AlertPhone, PhoneAlert } from './alertPhone.js';

const CHANNEL_ID = 'timers';

/** The shape of our own alert. Anything else on the phone is not ours. */
const ourAlert = z
    .object({
        identifier: z.string(),
        content: z.object({
            title: z.string(),
            body: z.string(),
            data: z.object({ run: z.number().int(), endsAt: z.number() }),
        }),
    })
    .transform(({ identifier, content: { title, body, data } }): PhoneAlert => ({
        id: identifier,
        title,
        body,
        ...data,
    }));

function read(request: unknown): PhoneAlert | undefined {
    return ourAlert.safeParse(request).data;
}

/**
 * @param channelName The name Android shows for the timer channel, in the cook's language.
 * @sideEffect Every method talks to the phone.
 */
export function createAlertPhone(channelName: () => string): AlertPhone {
    /** The taps already handed on: the library can give the tap that started the app twice. */
    const taken = new Set<string>();

    /** Android asks its question, and takes an alert, only once a channel exists. A no-op on iOS. */
    async function makeChannel(): Promise<void> {
        await setNotificationChannelAsync(CHANNEL_ID, { name: channelName(), importance: AndroidImportance.HIGH });
    }

    return {
        async permission() {
            const { status, granted, canAskAgain } = await getPermissionsAsync();

            if (status !== 'granted') {
                // `granted` with another status is Android's app switch turned off, which no question can undo.
                // Android 13 says "denied" before the first question, and still allows one after the first refusal.
                return !granted && canAskAgain ? 'neverAsked' : 'off';
            }

            const channel = await getNotificationChannelAsync(CHANNEL_ID);

            return channel?.importance === AndroidImportance.NONE ? 'off' : 'on';
        },
        async ask() {
            await makeChannel();
            await requestPermissionsAsync();
        },
        openSettings: () => Linking.openSettings(),
        async list() {
            const requests = await getAllScheduledNotificationsAsync();

            return requests.flatMap((request) => read(request) ?? []);
        },
        async set({ id, run, endsAt, title, body }) {
            await makeChannel();
            await scheduleNotificationAsync({
                identifier: id,
                content: { title, body, sound: 'default', data: { run, endsAt } },
                trigger: { type: SchedulableTriggerInputTypes.DATE, date: endsAt, channelId: CHANNEL_ID },
            });
        },
        cancel: (id) => cancelScheduledNotificationAsync(id),
        dismissAll: () => dismissAllNotificationsAsync(),
        async removeAll() {
            await cancelAllScheduledNotificationsAsync();
            await dismissAllNotificationsAsync();
        },
        onTap(listener) {
            function take(response: NotificationResponse): void {
                const alert = read(response.notification.request);

                if (alert === undefined) {
                    return;
                }

                const tap = `${alert.id}:${response.notification.date}`;

                // Cleared before the listener, so a restart of the tree cannot use it again.
                clearLastNotificationResponse();

                if (!taken.has(tap)) {
                    taken.add(tap);
                    listener({ id: alert.id, run: alert.run });
                }
            }

            const subscription = addNotificationResponseReceivedListener(take);
            const launched = getLastNotificationResponse();

            if (launched !== null) {
                take(launched);
            }

            return () => subscription.remove();
        },
        onReceived(listener) {
            const subscription = addNotificationReceivedListener(({ request }) => {
                const alert = read(request);

                if (alert !== undefined) {
                    listener({ id: alert.id, run: alert.run });
                }
            });

            return () => subscription.remove();
        },
    };
}
