/**
 * @module oneTabAlarmSound — with several tabs of a cook open, one of them plays the alarm (KTD9a, decision 0232).
 * Every tab still shows the ring; only the holder of one Web Lock calls the inner sound. A tab the cook can see and
 * has touched takes the lock from the others, and a tab whose `play` is refused gives it back.
 *
 * @pattern Proxy — the same `AlarmSound` port, with access to `play` controlled by the lock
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
    /** Goes up when a ring ends, so a grant that arrives afterwards is given back. */
    let ring = 0;
    let primed = false;
    let reported = false;
    /** Set while this tab holds the lock. */
    let release: (() => void) | undefined;
    let waiting: AbortController | undefined;
    let stealing = false;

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
        release?.();
        release = undefined;
    }

    function request(manager: AlarmLocks, steal: boolean): void {
        const asked = ring;
        const controller = steal ? undefined : new AbortController();
        let held: (() => void) | undefined;
        /** Set once the browser rejected this request: a callback that still comes must not play. */
        let dead = false;

        if (controller === undefined) {
            stealing = true;
        } else {
            waiting = controller;
        }

        /** This request is no longer on its way. A flag or a wait of a later ring stays. */
        const settled = (): void => {
            if (controller === undefined) {
                stealing &&= asked !== ring;
            } else if (waiting === controller) {
                waiting = undefined;
            }
        };

        const hold = (): Promise<void> | undefined => {
            if (dead || controller?.signal.aborted === true) {
                return undefined;
            }

            settled();

            if (!ringing || asked !== ring || release !== undefined) {
                return undefined;
            }

            return new Promise<void>((resolve) => {
                held = resolve;
                release = resolve;
                inner.play();
            });
        };

        manager
            .request(lockName, controller === undefined ? { steal: true } : { signal: controller.signal }, hold)
            .catch((error: unknown) => {
                // This tab's own cancel.
                if (controller?.signal.aborted === true) {
                    return;
                }

                dead = true;
                settled();

                if (!isAbort(error)) {
                    // The browser gives no lock: this tab plays for itself, as one without Web Locks does.
                    report(error, { alarmSound: 'lock' });

                    if (ringing && asked === ring) {
                        inner.play();
                    }

                    return;
                }

                // This request held the lock and let go itself (a refusal, a stop): it is not waited for again.
                if (held !== undefined && release !== held) {
                    return;
                }

                // Another tab took the lock from this one, before or after it ran: stop, and wait for it.
                if (held !== undefined) {
                    letGo();
                }

                if (ringing && asked === ring && release === undefined && !stealing && waiting === undefined) {
                    request(manager, false);
                }
            });
    }

    /** Asks as far as this tab may: a touched tab in view takes the lock, one that was seen or touched waits. */
    const ask = (manager: AlarmLocks): void => {
        const { visible, activated, seen } = page();
        const tapped = primed || activated;

        if (release !== undefined || stealing) {
            return;
        }

        if (visible && tapped) {
            waiting?.abort();
            waiting = undefined;
            request(manager, true);
        } else if (waiting === undefined && (visible || seen || tapped)) {
            request(manager, false);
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

            if (release === undefined) {
                ask(locks);
            } else {
                inner.play();
            }
        },
        stop: () => {
            ringing = false;
            ring += 1;
            stealing = false;
            waiting?.abort();
            waiting = undefined;
            letGo();
        },
    };
}
