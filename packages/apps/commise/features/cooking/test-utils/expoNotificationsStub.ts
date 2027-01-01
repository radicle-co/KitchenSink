/**
 * Vitest stand-in for `expo-notifications` under the native lane. The real module binds native code jsdom cannot load.
 * It is a phone that was never asked and holds nothing; each changing call is written to one list.
 */

/** The changing calls, written as `name` or `name:argument`, in the order the code made them. */
export const expoNotificationsCalls: string[] = [];

export const AndroidImportance = { NONE: 2, HIGH: 6 };
export const SchedulableTriggerInputTypes = { DATE: 'date' };

const subscription = { remove: () => undefined };
const record = (call: string) => async () => {
    expoNotificationsCalls.push(call);
};

export const addNotificationReceivedListener = () => subscription;
export const addNotificationResponseReceivedListener = () => subscription;
export const getLastNotificationResponse = () => null;
export const clearLastNotificationResponse = () => undefined;
export const getPermissionsAsync = async () => ({ status: 'undetermined', granted: false, canAskAgain: true });
export const requestPermissionsAsync = record('requestPermissionsAsync');
export const getNotificationChannelAsync = async () => null;
export const setNotificationChannelAsync = async (_id: string, { name }: { readonly name: string }) => {
    expoNotificationsCalls.push(`setNotificationChannelAsync:${name}`);
};
export const getAllScheduledNotificationsAsync = async () => [];
export const scheduleNotificationAsync = record('scheduleNotificationAsync');
export const cancelScheduledNotificationAsync = record('cancelScheduledNotificationAsync');
export const cancelAllScheduledNotificationsAsync = record('cancelAllScheduledNotificationsAsync');
export const dismissAllNotificationsAsync = record('dismissAllNotificationsAsync');
