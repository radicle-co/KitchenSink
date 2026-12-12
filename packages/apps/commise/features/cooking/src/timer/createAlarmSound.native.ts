/**
 * @module createAlarmSound.native — the alarm sound on a phone: one `expo-audio` player behind the `AlarmSound` port,
 * and a repeating vibration that runs whether or not the sound does.
 *
 * @pattern Ports and Adapters — the native adapter of `AlarmSound`; the app root builds one and injects it
 * @pattern Lazy Initialization — the audio mode and the player are made on the first prime or play
 */
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer, type AudioSource } from 'expo-audio';
import { Platform, Vibration } from 'react-native';

import type { ErrorReporter } from '@commise/features-core';

import type { AlarmSound } from './alarmSound.js';

/**
 * One buzz per 1.2 s loop. Android reads the array as off, on, off; iOS reads every entry after the first as a gap
 * before a fixed-length buzz.
 */
function vibrationPattern(): number[] {
    return Platform.select({ android: [0, 400, 800], ios: [0, 1200], default: [0, 400, 800] });
}

/**
 * Build the native alarm sound.
 *
 * @param source - The bundled alarm file, as `require` returns it.
 * @param onFailure - Told about every failure the adapter swallows, with `{ alarmSound: '<operation>' }`. Required.
 * @returns The sound: `prime` readies the audio mode, `play` loops and vibrates, `stop` ends both.
 * @sideEffect Sets the app's audio mode once, drives one audio player, and starts and cancels the vibration.
 *
 * `stop` pauses and rewinds the player and nothing more. It must not call `setIsAudioActiveAsync(false)`: expo-audio
 * 57 then sets `audioEnabled = false` on Android and every later `play` returns early (`AudioModule.kt:238-241`,
 * `:468`), so the next alarm would be silent. `pause` already hands the audio back: Android releases audio focus once
 * no player plays (`:136`, `:365-367`), and iOS deactivates the session with `.notifyOthersOnDeactivation`
 * (`AudioModule.swift:244-247`, `:828-840`).
 */
export function createAlarmSound(source: AudioSource, onFailure: ErrorReporter): AlarmSound {
    let ready: Promise<void> | undefined;
    let starting: Promise<void> | undefined;
    let player: AudioPlayer | undefined;
    let ringing = false;
    // True from the moment a ring begins until its first start, so only a new ring rewinds the loop.
    let rewind = false;

    // The playback category sounds through the iOS silent switch; ducking keeps the cook's own audio going; no
    // background playback keeps this foreground-only. A failure leaves the alarm to the vibration.
    const prepare = (): Promise<void> => {
        ready ??= setAudioModeAsync({
            playsInSilentMode: true,
            interruptionMode: 'duckOthers',
            shouldPlayInBackground: false,
        }).catch((error: unknown) => {
            // Forget the failure, so the next prime or play asks again.
            ready = undefined;
            onFailure(error, { alarmSound: 'mode' });
        });

        return ready;
    };

    const start = (): void => {
        if (!ringing) {
            return;
        }

        try {
            player ??= createAudioPlayer(source);
            player.loop = true;

            if (rewind) {
                rewind = false;
                player.seekTo(0).catch((error: unknown) => {
                    onFailure(error, { alarmSound: 'seek' });
                });
            }

            player.play();
        } catch (error) {
            // No error state: the cook is already looking at the alarm, and the vibration is running. The next play
            // makes a fresh player, and the broken one is let go.
            onFailure(error, { alarmSound: 'play' });

            try {
                player?.remove();
            } catch {
                // Already gone.
            }

            player = undefined;
        }
    };

    return {
        prime: () => {
            void prepare();
        },
        play: () => {
            if (ringing && player?.playing === true) {
                return;
            }

            if (!ringing) {
                ringing = true;
                rewind = true;
                Vibration.vibrate(vibrationPattern(), true);
            }

            // One start in flight: a second play while the mode or the player is still coming up must not queue another.
            starting ??= prepare()
                .then(start)
                .finally(() => {
                    starting = undefined;
                });
        },
        stop: () => {
            ringing = false;
            Vibration.cancel();

            try {
                player?.pause();
                player?.seekTo(0).catch((error: unknown) => {
                    onFailure(error, { alarmSound: 'stop' });
                });
            } catch (error) {
                // A player the OS already released has nothing left to stop.
                onFailure(error, { alarmSound: 'stop' });
            }
        },
    };
}
