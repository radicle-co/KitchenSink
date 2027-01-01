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

/** This phone's memory that its notification question was shown. It outlives the app's process. */
export interface AlertsAsked {
    wasShown(): Promise<boolean>;
    markShown(): Promise<void>;
}

/**
 * @param channelName The name Android shows for the timer channel, in the cook's language.
 * @param asked Needed on Android only, which answers the same before its question and after one refusal.
 * @sideEffect Every method talks to the phone.
 */
export function createAlertPhone(channelName: () => string, asked: AlertsAsked): AlertPhone {
    /** The taps already handed on: the library can give the tap that started the app twice. */
    const taken = new Set<string>();

    /** Android asks its question, and takes an alert, only once a channel exists. A no-op on iOS. */
    async function makeChannel(): Promise<void> {
        await setNotificationChannelAsync(CHANNEL_ID, { name: channelName(), importance: AndroidImportance.HIGH });
    }

    /** A memory that cannot be read counts as shown, so the question never comes back after a no. */
    async function shownBefore(): Promise<boolean> {
        try {
            return await asked.wasShown();
        } catch {
            return true;
        }
    }

    return {
        async permission() {
            const answer = await getPermissionsAsync();
            const { granted, canAskAgain } = answer;
            // Widened from the library's enum: its words are what the phone says.
            const status: string = answer.status;

            if (status !== 'granted') {
                // `granted` with another status is Android's app switch turned off, which no question can undo.
                if (granted || !canAskAgain) {
                    return 'off';
                }

                // Only the iPhone says "undetermined". Android says "denied" both before its question and after one no.
                return status === 'undetermined' || !(await shownBefore()) ? 'neverAsked' : 'off';
            }

            const channel = await getNotificationChannelAsync(CHANNEL_ID);

            return channel?.importance === AndroidImportance.NONE ? 'off' : 'on';
        },
        async ask() {
            await makeChannel();
            await requestPermissionsAsync();
            await asked.markShown();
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

                const tap = `${alert.id}:${String(response.notification.date)}`;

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

            return () => {
                subscription.remove();
            };
        },
        onReceived(listener) {
            const subscription = addNotificationReceivedListener(({ request }) => {
                const alert = read(request);

                if (alert !== undefined) {
                    listener({ id: alert.id, run: alert.run });
                }
            });

            return () => {
                subscription.remove();
            };
        },
    };
}
