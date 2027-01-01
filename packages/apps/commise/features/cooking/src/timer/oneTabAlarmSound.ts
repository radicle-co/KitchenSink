/**
 * @module oneTabAlarmSound — with several tabs of a cook open, one of them plays the alarm (KTD9a, decision 0232).
 * Every tab still shows the ring; only the holder of one Web Lock calls the inner sound. A tab the cook can see and
 * has touched takes the lock from the others, and a tab whose `play` is refused gives it back.
 *
 * @pattern Proxy — the same `AlarmSound` port, with access to `play` controlled by the lock
 * @pattern State — what this tab has to do with the lock
 */
import type { ErrorReporter } from '@commise/features-core';

import type { AlarmSound } from './alarmSound.js';

/** What the browser says about this page now. */
interface AlarmPage {
    readonly visible: boolean;
    /** A person has touched this page (`navigator.userActivation`). */
    readonly activated: boolean;
    /** It was in view at least once since the watch on it began. */
    readonly seen: boolean;
}

/** The one call of `navigator.locks` the wrapper makes. */
interface AlarmLocks {
    request(
        name: string,
        options: { readonly steal?: boolean; readonly signal?: AbortSignal },
        callback: () => unknown,
    ): Promise<unknown>;
}

/** What the wrapper is built from. */
export interface OneTabAlarmSoundOptions {
    /** Builds the sound this tab plays, which tells `onRefused` of a `play` the browser refused. */
    readonly soundOf: (onFailure: ErrorReporter, onRefused: () => void) => AlarmSound;
    readonly onFailure: ErrorReporter;
    /** `navigator.locks`, or `undefined` where there is none: then tabs share no record and each plays its own. */
    readonly locks: AlarmLocks | undefined;
    /** The lock every tab of this cook asks for. */
    readonly lockName: string;
    /** Reads the page at each ask. An app builds it with `watchBrowserPage`. */
    readonly page: () => AlarmPage;
}

/**
 * Reads the browser's page, and remembers from now on whether it was ever in view.
 *
 * @returns The reader. A render must not call this: an app root calls it once and passes the reader as `page`.
 * @sideEffect Adds a `visibilitychange` listener that stays for the page's life.
 */
export function watchBrowserPage(): () => AlarmPage {
    // The server builds the sound too, and it never asks.
    if (typeof document === 'undefined') {
        return () => ({ visible: false, activated: false, seen: false });
    }

    const inView = (): boolean => document.visibilityState === 'visible';
    let seen = inView();

    document.addEventListener('visibilitychange', () => {
        seen ||= inView();
    });

    return () => ({
        visible: inView(),
        activated: 'userActivation' in navigator && navigator.userActivation.hasBeenActive,
        seen,
    });
}

/** What this tab has to do with the lock. Each request makes its own object, so a late answer finds another one here. */
type LockState =
    | { readonly kind: 'idle' }
    | { readonly kind: 'waiting'; readonly controller: AbortController }
    | { readonly kind: 'stealing' }
    | { readonly kind: 'holding'; readonly release: () => void };

const IDLE: LockState = { kind: 'idle' };

const isAbort = (error: unknown): boolean => error instanceof DOMException && error.name === 'AbortError';

/**
 * Build the alarm sound that plays in one tab.
 *
 * @param options - The inner sound, the reporter, the lock and the page.
 * @returns The sound.
 * @sideEffect `play` and `prime` request the lock; `stop` and a refusal give it back.
 */
export function createOneTabAlarmSound({
    soundOf,
    onFailure,
    locks,
    lockName,
    page,
}: OneTabAlarmSoundOptions): AlarmSound {
    if (locks === undefined) {
        return soundOf(onFailure, () => undefined);
    }

    let ringing = false;
    let primed = false;
    let reported = false;
    let lock: LockState = IDLE;

    /** One report for each ring, whatever failed. */
    const report: ErrorReporter = (error, context) => {
        if (!reported) {
            reported = true;
            onFailure(error, context);
        }
    };

    const inner: AlarmSound = soundOf(
        report,
        // A tab that cannot sound must not hold the lock. It asks again only at the next `prime` or `play`.
        () => {
            letGo();
        },
    );

    /** Silences this tab, then gives the lock back. The inner stop also keeps a later `prime` from starting the ring. */
    function letGo(): void {
        inner.stop();

        if (lock.kind === 'holding') {
            const { release } = lock;
            lock = IDLE;
            release();
        }
    }

    /** Takes back a wait or a steal that is on its way. */
    function cancel(): void {
        if (lock.kind === 'waiting') {
            lock.controller.abort();
        }

        lock = IDLE;
    }

    function request(manager: AlarmLocks, asking: Extract<LockState, { kind: 'waiting' | 'stealing' }>): void {
        /** Where this request stands: asking, then holding. */
        let mine: LockState = asking;
        lock = asking;

        const hold = (): Promise<void> | undefined => {
            // The ring ended, a newer request replaced this one, or the browser already refused it.
            if (lock !== asking) {
                return undefined;
            }

            return new Promise<void>((resolve) => {
                mine = { kind: 'holding', release: resolve };
                lock = mine;
                inner.play();
            });
        };

        manager
            .request(
                lockName,
                asking.kind === 'stealing' ? { steal: true } : { signal: asking.controller.signal },
                hold,
            )
            .catch((error: unknown) => {
                const current = lock === mine;

                if (!isAbort(error)) {
                    // The browser gives no lock: this tab plays for itself, as one without Web Locks does.
                    report(error, { alarmSound: 'lock' });

                    if (current) {
                        lock = IDLE;
                        inner.play();
                    }

                    return;
                }

                // This tab ended the request itself: a cancel, a stop or a refusal.
                if (!current) {
                    return;
                }

                // Another tab took the lock, before or after this request ran: stop, and wait for it.
                letGo();
                request(manager, { kind: 'waiting', controller: new AbortController() });
            });
    }

    /** Asks as far as this tab may: a touched tab in view takes the lock, one that was seen or touched waits. */
    const ask = (manager: AlarmLocks): void => {
        const { visible, activated, seen } = page();
        const tapped = primed || activated;

        if (lock.kind === 'holding' || lock.kind === 'stealing') {
            return;
        }

        if (visible && tapped) {
            cancel();
            request(manager, { kind: 'stealing' });
        } else if (lock.kind === 'idle' && (visible || seen || tapped)) {
            request(manager, { kind: 'waiting', controller: new AbortController() });
        }
    };

    return {
        prime: () => {
            primed = true;
            inner.prime();

            if (ringing) {
                ask(locks);
            }
        },
        play: () => {
            // A new ring has its own report, whatever a tap before it reported.
            reported &&= ringing;
            ringing = true;

            if (lock.kind === 'holding') {
                inner.play();
            } else {
                ask(locks);
            }
        },
        stop: () => {
            ringing = false;
            letGo();
            cancel();
        },
    };
}
