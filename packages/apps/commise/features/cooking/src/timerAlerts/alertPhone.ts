/**
 * @module alertPhone — the phone's notifications, as far as the timer alerts need them (plan 0020). The reconciler
 * talks to this; one adapter talks to the library.
 *
 * @pattern Ports and Adapters — the port of the timer alerts
 */

/**
 * `on` only when an alert can really show: the app's switch and, on Android, the timer channel. `neverAsked` means the
 * phone can still show its question, which on Android includes the time after one refusal.
 */
export type AlertPermission = 'neverAsked' | 'on' | 'off';

/** Which run of which timer an alert is about. */
export interface AlertRef {
    readonly id: string;
    readonly run: number;
}

/** One alert on the phone. Its identifier is the timer's id, so setting it again replaces it. */
export interface PhoneAlert extends AlertRef {
    readonly endsAt: number;
    readonly title: string;
    readonly body: string;
}

/**
 * The phone. Every call that returns a promise can reject. An alert whose data has a shape we do not know is not ours:
 * it is never listed and never reported.
 */
export interface AlertPhone {
    permission(): Promise<AlertPermission>;
    /** Opens the phone's own question. */
    ask(): Promise<void>;
    openSettings(): Promise<void>;
    /** The alerts still to come. */
    list(): Promise<readonly PhoneAlert[]>;
    set(alert: PhoneAlert): Promise<void>;
    cancel(id: string): Promise<void>;
    /** Removes every alert that is shown. */
    dismissAll(): Promise<void>;
    /** Removes every alert, those to come and those shown. */
    removeAll(): Promise<void>;
    /** A tap on an alert, also the tap that started the app. */
    onTap(listener: (tap: AlertRef) => void): () => void;
    /** An alert that came while the app was in front, so nobody saw it. */
    onReceived(listener: (alert: AlertRef) => void): () => void;
}
