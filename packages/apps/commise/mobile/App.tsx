// 0002-K1 SPIKE, never merged: replaces the app with the alert harness (decisions/0219).
import * as Notifications from 'expo-notifications';
import { registerRootComponent } from 'expo';
import { useEffect, useState } from 'react';
import { Platform, Text, View } from 'react-native';

const CHANNEL = 'k1';
const FIVE_MIN = 5 * 60_000;

function schedule(identifier: string, at: number): Promise<string> {
    return Notifications.scheduleNotificationAsync({
        identifier,
        content: {
            title: `K1 ${identifier}`,
            body: new Date(at).toISOString(),
            data: { step: identifier },
            sound: 'default',
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
    });
}

async function run(log: (line: string) => void): Promise<void> {
    if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync(CHANNEL, {
            name: 'K1',
            importance: Notifications.AndroidImportance.HIGH,
            sound: 'default',
        });
    }

    const { granted } = await Notifications.requestPermissionsAsync();
    const channel = Platform.OS === 'android' ? await Notifications.getNotificationChannelAsync(CHANNEL) : null;
    log(`K1 granted=${granted} channelImportance=${String(channel?.importance)}`);

    // A launch from a tap must show what was tapped, and must not replace the alerts under test.
    const tapped = Notifications.getLastNotificationResponse();

    if (tapped) {
        log(`K1 tapped step=${String(tapped.notification.request.content.data?.['step'])}`);
        return;
    }

    await Notifications.cancelAllScheduledNotificationsAsync();

    const now = Date.now();
    await schedule('kept', now + FIVE_MIN);
    await schedule('cancelled', now + FIVE_MIN);
    await schedule('moved', now + FIVE_MIN);
    await Notifications.cancelScheduledNotificationAsync('cancelled');
    await schedule('moved', now + FIVE_MIN + 2 * 60_000);
    // Android: read these two windows from `dumpsys alarm`, then they are removed. Nobody waits for them.
    await schedule('fortyMinutes', now + 40 * 60_000);
    await schedule('threeHours', now + 180 * 60_000);

    const pending = await Notifications.getAllScheduledNotificationsAsync();
    log(`K1 now=${new Date(now).toISOString()} pending=${pending.map((request) => request.identifier).join(',')}`);
    setTimeout(() => {
        void Notifications.cancelScheduledNotificationAsync('fortyMinutes');
        void Notifications.cancelScheduledNotificationAsync('threeHours');
    }, 60_000);
}

function Harness() {
    const [lines, setLines] = useState<string[]>([]);

    useEffect(() => {
        const log = (line: string): void => {
            console.warn(line);
            setLines((before) => [...before, line]);
        };
        run(log).catch((error: unknown) => log(`K1 error ${String(error)}`));
    }, []);

    return (
        <View style={{ padding: 60 }}>
            {lines.map((line) => (
                <Text key={line}>{line}</Text>
            ))}
        </View>
    );
}

registerRootComponent(Harness);
