/**
 * @module createAlarmSound — the alarm sound on the web: one detached `HTMLAudioElement` behind the `AlarmSound` port.
 * An element, not Web Audio, because iOS Safari mutes Web Audio on the silent switch and plays a media element.
 *
 * @pattern Ports and Adapters — the web adapter of `AlarmSound`; the app root builds one and injects it
 * @pattern Lazy Initialization — nothing is created before the first call, so building it at module scope is safe
 *     under server rendering
 */
import type { ErrorReporter } from '@commise/features-core';

import type { AlarmSound } from './alarmSound.js';

/** The Safari 17 audio session, which lib.dom does not type yet. */
interface AudioSessionHolder {
    readonly audioSession: { type: string };
}

function hasAudioSession(value: unknown): value is AudioSessionHolder {
    return typeof value === 'object' && value !== null && 'audioSession' in value && Boolean(value.audioSession);
}

/**
 * Set the page's audio session where the browser has one. `playback` sounds on the iOS silent switch but is exclusive,
 * so it can pause the cook's own music. `ambient` mixes with other audio. Only the ring takes `playback`.
 */
function setSessionType(type: 'ambient' | 'playback'): void {
    if (hasAudioSession(navigator)) {
        navigator.audioSession.type = type;
    }
}

/** A play that a later `pause` (a stop) cut short. */
const isInterrupted = (error: unknown): boolean => error instanceof Error && error.name === 'AbortError';

/** A refusal that is expected, not a fault: no tap yet (`NotAllowedError`), or a stop cut the play short. */
const isExpected = (error: unknown): boolean =>
    isInterrupted(error) || (error instanceof Error && error.name === 'NotAllowedError');

/**
 * Build the web alarm sound.
 *
 * @param src - Where the browser fetches the alarm file.
 * @param onFailure - Told about a play the browser refused for a real reason. Required, so no root forgets it.
 * @param onRefused - Told about every ring the browser did not play, after the report.
 * @returns The sound: `prime` unlocks playback inside a tap, `play` loops it, `stop` ends it.
 * @sideEffect `prime`, `play` and `stop` drive an audio element and may set `navigator.audioSession.type`.
 */
export function createAlarmSound(src: string, onFailure: ErrorReporter, onRefused?: () => void): AlarmSound {
    let element: HTMLAudioElement | undefined;
    let reportedThisRing = false;

    const ensure = (): HTMLAudioElement => {
        if (element === undefined) {
            element = new Audio(src);
            element.preload = 'auto';
        }

        return element;
    };

    return {
        prime: () => {
            const audio = ensure();

            // A prime during a ring must not rewind it, and its late pause must not silence it (Undo primes, then restores).
            // A ring whose play was refused is paused with the loop still set, and the next tap must unlock it.
            if (audio.loop && !audio.paused) {
                return;
            }

            // A prime in a ring whose play was refused must not drop the ring out of the session that sounds on silent.
            setSessionType(audio.loop ? 'playback' : 'ambient');
            audio.muted = false;
            audio.currentTime = 0;
            // The file starts with silence, so this unlock is inaudible. A rejection (no gesture) changes nothing.
            audio
                .play()
                .then(() => {
                    if (!audio.loop) {
                        audio.pause();
                    }

                    return undefined;
                })
                .catch((error: unknown) => {
                    if (!isExpected(error)) {
                        onFailure(error, { alarmSound: 'prime' });
                    }
                });
        },
        play: () => {
            const audio = ensure();

            if (!audio.paused && audio.loop) {
                return;
            }

            setSessionType('playback');
            audio.loop = true;
            audio.muted = false;
            audio.currentTime = 0;
            // A ring the browser refuses (no gesture) is reported once, however often a focus event retries it.
            audio.play().catch((error: unknown) => {
                if (isInterrupted(error)) {
                    return;
                }

                if (!reportedThisRing) {
                    reportedThisRing = true;
                    onFailure(error, { alarmSound: 'play' });
                }

                onRefused?.();
            });
        },
        stop: () => {
            if (element === undefined) {
                return;
            }

            reportedThisRing = false;
            setSessionType('ambient');
            element.loop = false;
            element.pause();
            element.currentTime = 0;
        },
    };
}
