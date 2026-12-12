/**
 * @module createAlarmSound — the alarm sound on the web: one detached `HTMLAudioElement` behind the `AlarmSound` port.
 * An element, not Web Audio, because iOS Safari mutes Web Audio on the silent switch and plays a media element.
 *
 * @pattern Ports and Adapters — the web adapter of `AlarmSound`; the app root builds one and injects it
 * @pattern Lazy Initialization — nothing is created before the first call, so building it at module scope is safe
 *     under server rendering
 */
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

/**
 * Build the web alarm sound.
 *
 * @param src - Where the browser fetches the alarm file.
 * @returns The sound: `prime` unlocks playback inside a tap, `play` loops it, `stop` ends it.
 * @sideEffect `prime`, `play` and `stop` drive an audio element and may set `navigator.audioSession.type`.
 */
export function createAlarmSound(src: string): AlarmSound {
    let element: HTMLAudioElement | undefined;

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

            setSessionType('ambient');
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
                .catch(() => undefined);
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
            audio.play().catch(() => undefined);
        },
        stop: () => {
            if (element === undefined) {
                return;
            }

            setSessionType('ambient');
            element.loop = false;
            element.pause();
            element.currentTime = 0;
        },
    };
}
