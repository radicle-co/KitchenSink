import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createAlertPhone } from '../createAlertPhone.native.js';

type Listener = (event: unknown) => void;

const library = vi.hoisted(() => ({
    calls: [] as string[],
    received: new Set<(event: unknown) => void>(),
    responses: new Set<(event: unknown) => void>(),
    getPermissionsAsync: vi.fn(),
    requestPermissionsAsync: vi.fn(),
    getNotificationChannelAsync: vi.fn(),
    setNotificationChannelAsync: vi.fn(),
    getAllScheduledNotificationsAsync: vi.fn(),
    scheduleNotificationAsync: vi.fn(),
    cancelScheduledNotificationAsync: vi.fn(),
    cancelAllScheduledNotificationsAsync: vi.fn(),
    dismissAllNotificationsAsync: vi.fn(),
    getLastNotificationResponse: vi.fn(),
    clearLastNotificationResponse: vi.fn(),
    setNotificationHandler: vi.fn(),
    openSettings: vi.fn(),
}));

vi.mock('expo-notifications', () => ({
    ...library,
    AndroidImportance: { NONE: 2, HIGH: 6 },
    SchedulableTriggerInputTypes: { DATE: 'date' },
    addNotificationReceivedListener: (listener: Listener) => {
        library.received.add(listener);

        return { remove: () => library.received.delete(listener) };
    },
    addNotificationResponseReceivedListener: (listener: Listener) => {
        library.responses.add(listener);

        return { remove: () => library.responses.delete(listener) };
    },
}));

vi.mock('react-native', async (original) => ({
    ...(await original<object>()),
    Linking: { openSettings: library.openSettings },
}));

const ALERT = { id: 'timer-1', run: 2, endsAt: 1_800_000_000_000, title: 'Rice done', body: 'Curry, step 3' };

const request = (data: unknown, identifier = ALERT.id) => ({
    identifier,
    content: { title: ALERT.title, body: ALERT.body, data },
});
const OURS = request({ run: ALERT.run, endsAt: ALERT.endsAt });
const STRANGE = request({ url: 'https://example.com' }, 'someone-else');

const response = (of: unknown, date = 1) => ({ notification: { date, request: of } });
const emit = (listeners: Set<Listener>, event: unknown) => listeners.forEach((listener) => listener(event));

const phone = () => createAlertPhone(() => 'Timers');

beforeEach(() => {
    vi.clearAllMocks();
    library.calls.length = 0;
    library.received.clear();
    library.responses.clear();
    library.setNotificationChannelAsync.mockImplementation(async () => library.calls.push('channel'));
    library.scheduleNotificationAsync.mockImplementation(async () => library.calls.push('schedule'));
    library.requestPermissionsAsync.mockImplementation(async () => library.calls.push('ask'));
    library.getNotificationChannelAsync.mockResolvedValue({ importance: 6 });
    library.getPermissionsAsync.mockResolvedValue({ status: 'granted', granted: true, canAskAgain: true });
    library.getLastNotificationResponse.mockReturnValue(null);
});

describe('createAlertPhone', () => {
    it('makes the timer channel, then sets an alert at the exact end time under the timer id', async () => {
        await phone().set(ALERT);

        expect(library.calls).toEqual(['channel', 'schedule']);
        expect(library.setNotificationChannelAsync).toHaveBeenCalledWith('timers', { name: 'Timers', importance: 6 });
        expect(library.scheduleNotificationAsync).toHaveBeenCalledWith({
            identifier: 'timer-1',
            content: {
                title: 'Rice done',
                body: 'Curry, step 3',
                sound: 'default',
                data: { run: 2, endsAt: ALERT.endsAt },
            },
            trigger: { type: 'date', date: ALERT.endsAt, channelId: 'timers' },
        });
    });

    it('makes the channel before the question, which Android 13 needs', async () => {
        await phone().ask();

        expect(library.calls).toEqual(['channel', 'ask']);
    });

    it.each([
        ['allowed', { status: 'granted', granted: true, canAskAgain: true }, { importance: 6 }, 'on'],
        ['allowed, and iOS has no channels', { status: 'granted', granted: true, canAskAgain: true }, null, 'on'],
        ['the channel is blocked', { status: 'granted', granted: true, canAskAgain: true }, { importance: 2 }, 'off'],
        // Android 13 with the app's notification switch off: the permission stays granted.
        ['the app switch is off', { status: 'denied', granted: true, canAskAgain: true }, null, 'off'],
        ['never asked, iOS', { status: 'undetermined', granted: false, canAskAgain: true }, null, 'neverAsked'],
        ['never asked, Android 13', { status: 'denied', granted: false, canAskAgain: true }, null, 'neverAsked'],
        ['refused for good', { status: 'denied', granted: false, canAskAgain: false }, null, 'off'],
    ])('reads "%s"', async (_name, permissions, channel, expected) => {
        library.getPermissionsAsync.mockResolvedValue(permissions);
        library.getNotificationChannelAsync.mockResolvedValue(channel);

        await expect(phone().permission()).resolves.toBe(expected);
    });

    it('lists only the alerts with our data', async () => {
        library.getAllScheduledNotificationsAsync.mockResolvedValue([OURS, STRANGE]);

        await expect(phone().list()).resolves.toEqual([ALERT]);
    });

    it('cancels one, dismisses the shown ones, and removes both kinds', async () => {
        await phone().cancel('timer-1');

        expect(library.cancelScheduledNotificationAsync).toHaveBeenCalledWith('timer-1');

        await phone().dismissAll();

        expect(library.dismissAllNotificationsAsync).toHaveBeenCalledTimes(1);
        expect(library.cancelAllScheduledNotificationsAsync).not.toHaveBeenCalled();

        await phone().removeAll();

        expect(library.cancelAllScheduledNotificationsAsync).toHaveBeenCalledTimes(1);
        expect(library.dismissAllNotificationsAsync).toHaveBeenCalledTimes(2);
    });

    it('opens the settings of the app', async () => {
        await phone().openSettings();

        expect(library.openSettings).toHaveBeenCalledTimes(1);
    });

    it('reports an alert that came in front, only when it is ours', () => {
        const heard = vi.fn();
        const stop = phone().onReceived(heard);

        emit(library.received, { date: 1, request: STRANGE });
        emit(library.received, { date: 2, request: OURS });

        expect(heard.mock.calls).toEqual([[{ id: 'timer-1', run: 2 }]]);

        stop();

        expect(library.received.size).toBe(0);
    });

    it('gives each tap once and clears it, also the tap that started the app', () => {
        const tapped = vi.fn();
        library.getLastNotificationResponse.mockReturnValue(response(OURS));

        const stop = phone().onTap(tapped);
        emit(library.responses, response(OURS));

        expect(tapped.mock.calls).toEqual([[{ id: 'timer-1', run: 2 }]]);
        expect(library.clearLastNotificationResponse).toHaveBeenCalled();

        emit(library.responses, response(OURS, 3));

        expect(tapped).toHaveBeenCalledTimes(2);

        stop();

        expect(library.responses.size).toBe(0);
    });

    it('ignores a tap with data that is not ours', () => {
        const tapped = vi.fn();
        library.getLastNotificationResponse.mockReturnValue(response(STRANGE));

        phone().onTap(tapped);
        emit(library.responses, response(request(undefined)));

        expect(tapped).not.toHaveBeenCalled();
        expect(library.clearLastNotificationResponse).not.toHaveBeenCalled();
    });

    it('never sets a handler, so nothing shows while the app is in front', async () => {
        const made = phone();

        made.onReceived(vi.fn());
        made.onTap(vi.fn());
        await made.set(ALERT);

        expect(library.setNotificationHandler).not.toHaveBeenCalled();
    });
});
