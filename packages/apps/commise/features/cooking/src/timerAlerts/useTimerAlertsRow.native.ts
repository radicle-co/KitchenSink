/**
 * @module useTimerAlertsRow — the "Timer alerts" row of Profile (plan 0020, R14 and R15): what the phone allows now,
 * and what a press does. The reconciler reads the permission again at each return to the app.
 *
 * @pattern Observer — the reconciler's snapshot, read with `useSyncExternalStore`
 */
import { useMessages } from '@commise/i18n/react';
import { useContext, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { cookingMessages } from '../messages.js';
import { TimerAlertsContext } from './timerAlertsContext.js';

/** What the row draws and does. */
export interface TimerAlertsRow {
    readonly label: string;
    /** "On" only when an alert can really show. `undefined` until the phone answered. */
    readonly value: string | undefined;
    readonly hint: string;
    /** Said only when the press is sure to open the settings. */
    readonly spokenHint: string | undefined;
    readonly onPress: () => void;
}

const NEVER = (): (() => void) => () => undefined;
const NOTHING = (): undefined => undefined;

/**
 * The row's content.
 *
 * @returns The row, or `undefined` where the app has no timer alerts.
 */
export function useTimerAlertsRow(): TimerAlertsRow | undefined {
    const alerts = useContext(TimerAlertsContext);
    const copy = useMessages(cookingMessages).alerts.row;
    const permission = useSyncExternalStore(alerts?.subscribe ?? NEVER, alerts?.getSnapshot ?? NOTHING);

    if (alerts === null) {
        return undefined;
    }

    return {
        label: copy.label,
        value: permission && (permission === 'on' ? copy.on : copy.off),
        hint: Platform.OS === 'android' ? copy.lineAndroid : copy.line,
        spokenHint: permission === 'on' || permission === 'off' ? copy.opensSettings : undefined,
        onPress: () => void alerts.press(),
    };
}
