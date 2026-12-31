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
export interface AlarmPage {
    readonly visible: boolean;
    /** A person has touched this page (`navigator.userActivation`). */
    readonly activated: boolean;
}

/** The one call of `navigator.locks` the wrapper makes. */
export interface AlarmLocks {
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
    readonly page?: () => AlarmPage;
}

const browserPage = (): AlarmPage => ({
    visible: document.visibilityState === 'visible',
    activated: navigator.userActivation?.hasBeenActive === true,
});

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
    page = browserPage,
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
        () => letGo(),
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

        if (controller === undefined) {
            stealing = true;
        } else {
            waiting = controller;
        }

        const hold = (): Promise<void> | undefined => {
            if (controller === undefined) {
                stealing = false;
            } else if (waiting === controller) {
                waiting = undefined;
            }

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
                if (!isAbort(error)) {
                    // The browser gives no lock: this tab plays for itself, as one without Web Locks does.
                    stealing = false;
                    waiting = undefined;
                    report(error, { alarmSound: 'lock' });

                    if (ringing && asked === ring) {
                        inner.play();
                    }
                } else if (held !== undefined && release === held) {
                    // Another tab took the lock from this one: stop, and wait for it to come free.
                    letGo();
                    request(manager, false);
                }
            });
    }

    /** Asks as far as this tab may: a touched tab in view takes the lock, a tab that might sound waits for it. */
    const ask = (manager: AlarmLocks): void => {
        const { visible, activated } = page();
        const tapped = primed || activated;

        if (release !== undefined || stealing) {
            return;
        }

        if (visible && tapped) {
            waiting?.abort();
            waiting = undefined;
            request(manager, true);
        } else if (waiting === undefined && (visible || tapped)) {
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
            reported = false;
            stealing = false;
            waiting?.abort();
            waiting = undefined;
            letGo();
        },
    };
}
