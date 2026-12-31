/**
 * The native alarm sound against the `expo-audio` stub and a spy on `Vibration`. The silent-switch rule (AE8) is the
 * ORDER: the audio mode is set, with exactly the three SDK 57 fields, before the first `play`. The stub writes both to
 * one list, so a mutant that plays first fails here.
 */
import type { ErrorReporter } from '@commise/features-core';
import { Vibration } from 'react-native';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
    expoAudioCalls,
    modeGate,
    playFailsEverywhere,
    playingLag,
    resetExpoAudio,
    settlePlaying,
    stubPlayers,
} from '../../../test-utils/expoAudioStub';
import { createAlarmSound } from '../createAlarmSound.native';

const MODE = 'setAudioMode:{"playsInSilentMode":true,"interruptionMode":"duckOthers","shouldPlayInBackground":false}';

let os: 'android' | 'ios' = 'android';

vi.mock('react-native', async (importOriginal) => {
    const original = await importOriginal<typeof import('react-native')>();

    return {
        ...original,
        Platform: { ...original.Platform, select: (choices: Record<string, unknown>) => choices[os] },
    };
});

/** Let the mode promise and its continuation run. */
const settle = async (): Promise<void> => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
};

const onFailure = vi.fn<ErrorReporter>();
const vibrate = vi.spyOn(Vibration, 'vibrate');
const cancel = vi.spyOn(Vibration, 'cancel');

beforeEach(() => {
    resetExpoAudio();
    onFailure.mockClear();
    vibrate.mockClear();
    cancel.mockClear();
    os = 'android';
});

describe('createAlarmSound (native)', () => {
    it('does nothing until the first prime or play, and stop before then is safe', () => {
        const sound = createAlarmSound(7, onFailure);

        sound.stop();

        expect(expoAudioCalls).toEqual([]);
        expect(cancel).toHaveBeenCalled();
        // A stop with no player is not a failure.
        expect(onFailure).not.toHaveBeenCalled();
    });

    it('prime sets the audio mode and nothing else, and only once across primes and plays', async () => {
        const sound = createAlarmSound(7, onFailure);

        sound.prime();
        sound.prime();
        await settle();

        expect(expoAudioCalls).toEqual([MODE]);

        sound.play();
        await settle();

        expect(expoAudioCalls.filter((call) => call.startsWith('setAudioMode'))).toEqual([MODE]);
    });

    it('sets exactly the three fields, and never the deprecated Android one', async () => {
        createAlarmSound(7, onFailure).prime();
        await settle();

        expect(expoAudioCalls[0]).not.toContain('interruptionModeAndroid');
        expect(JSON.parse(expoAudioCalls[0]?.slice('setAudioMode:'.length) ?? '{}')).toEqual({
            playsInSilentMode: true,
            interruptionMode: 'duckOthers',
            shouldPlayInBackground: false,
        });
    });

    it('sets the mode BEFORE the first play, then loads the source, rewinds and plays on loop', async () => {
        createAlarmSound(7, onFailure).play();
        await settle();

        expect(expoAudioCalls).toEqual([MODE, 'createPlayer:7', 'seekTo:0', 'play:loop=true']);
    });

    it('starts vibrating at once, before the audio mode has resolved', () => {
        createAlarmSound(7, onFailure).play();

        expect(vibrate).toHaveBeenCalledTimes(1);
        expect(expoAudioCalls).toEqual([MODE]);
    });

    it('vibrates even when play throws', async () => {
        const sound = createAlarmSound(7, onFailure);

        sound.prime();
        await settle();
        sound.play();
        await settle();
        sound.stop();
        const player = stubPlayers.at(0);

        if (player === undefined) {
            throw new Error('no player');
        }

        player.failPlay = true;
        vibrate.mockClear();
        sound.play();

        await settle();
        expect(vibrate).toHaveBeenCalledTimes(1);
    });

    it('uses the Android pattern on Android and the iOS pattern on iOS, repeating', () => {
        os = 'android';
        createAlarmSound(7, onFailure).play();
        os = 'ios';
        createAlarmSound(7, onFailure).play();

        expect(vibrate.mock.calls).toEqual([
            [[0, 400, 800], true],
            [[0, 1200], true],
        ]);
    });

    it('a second play while playing does nothing', async () => {
        const sound = createAlarmSound(7, onFailure);

        sound.play();
        await settle();
        sound.play();
        await settle();

        expect(expoAudioCalls.filter((call) => call.startsWith('play'))).toHaveLength(1);
        expect(vibrate).toHaveBeenCalledTimes(1);
    });

    it('resumes a ringing player the OS stopped, without a rewind and without vibrating again', async () => {
        const sound = createAlarmSound(7, onFailure);

        sound.play();
        await settle();
        const player = stubPlayers.at(0);

        if (player === undefined) {
            throw new Error('no player');
        }

        player.playing = false;
        expoAudioCalls.length = 0;
        sound.play();
        await settle();

        // TEST-CHANGE: this row used to expect a second rewind; a replay must resume where the loop was.
        expect(expoAudioCalls).toEqual(['play:loop=true']);
        expect(vibrate).toHaveBeenCalledTimes(1);
    });

    it('a replay while the device still reports not playing makes no second player and no rewind', async () => {
        playingLag.on = true;
        const sound = createAlarmSound(7, onFailure);

        sound.play();
        await settle();
        sound.play();
        await settle();

        // `playing` lags (as on a device): the replay may call play again, but it never rewinds or rebuilds.
        expect(stubPlayers).toHaveLength(1);
        expect(expoAudioCalls.filter((call) => call.startsWith('seekTo'))).toEqual(['seekTo:0']);

        settlePlaying();

        expect(stubPlayers.at(0)?.playing).toBe(true);
    });

    it('stop cancels the vibration, pauses and rewinds the player', async () => {
        const sound = createAlarmSound(7, onFailure);

        sound.play();
        await settle();
        expoAudioCalls.length = 0;
        cancel.mockClear();
        sound.stop();

        expect(cancel).toHaveBeenCalledTimes(1);
        expect(expoAudioCalls).toEqual(['pause', 'seekTo:0']);
    });

    it('a stop before the mode resolves causes no late play', async () => {
        modeGate.held = true;
        const sound = createAlarmSound(7, onFailure);

        sound.play();
        await settle();

        // The mode is still held: nothing may have started before it resolves.
        expect(expoAudioCalls.filter((call) => call.startsWith('play'))).toEqual([]);

        sound.stop();
        modeGate.release();
        await settle();

        expect(expoAudioCalls.filter((call) => call.startsWith('play'))).toEqual([]);

        // The gate really opened: the next ring plays once.
        sound.play();
        await settle();

        expect(expoAudioCalls.filter((call) => call.startsWith('play'))).toEqual(['play:loop=true']);
    });

    it('plays again after a stop', async () => {
        const sound = createAlarmSound(7, onFailure);

        sound.play();
        await settle();
        sound.stop();
        sound.play();
        await settle();

        expect(expoAudioCalls.filter((call) => call.startsWith('play'))).toHaveLength(2);
        expect(stubPlayers).toHaveLength(1);
    });

    it('retries the audio mode after it was refused once', async () => {
        modeGate.failNext = true;
        const sound = createAlarmSound(7, onFailure);

        sound.prime();
        await settle();
        sound.prime();
        await settle();

        expect(expoAudioCalls.filter((call) => call.startsWith('setAudioMode'))).toEqual([MODE, MODE]);
        expect(onFailure).toHaveBeenCalledTimes(1);
        expect(onFailure).toHaveBeenCalledWith(expect.any(Error), { alarmSound: 'mode' });

        sound.play();
        await settle();

        expect(expoAudioCalls).toContain('play:loop=true');
    });

    it('rings from a fresh player after ONE play when the first player fails to start, and drops the broken one', async () => {
        const sound = createAlarmSound(7, onFailure);

        sound.play();
        await settle();
        sound.stop();

        const broken = stubPlayers.at(0);

        if (broken === undefined) {
            throw new Error('no player');
        }

        broken.failPlay = true;
        sound.play();
        await settle();

        expect(stubPlayers).toHaveLength(2);
        expect(expoAudioCalls).toContain('remove');
        expect(stubPlayers[1]?.playing).toBe(true);
        expect(onFailure).toHaveBeenCalledWith(expect.any(Error), { alarmSound: 'play' });
    });

    it('tries a fresh player only once per start: a second failure leaves the vibration and the next play tries again', async () => {
        const sound = createAlarmSound(7, onFailure);

        sound.play();
        await settle();
        sound.stop();
        const first = stubPlayers.at(0);

        if (first === undefined) {
            throw new Error('no player');
        }

        first.failPlay = true;
        playFailsEverywhere.on = true;
        sound.play();
        await settle();

        expect(stubPlayers).toHaveLength(2);
        expect(stubPlayers.some((player) => player.playing)).toBe(false);
        // Changed on purpose in U5b PR 2 (staff decision 24, qse addendum 3): PR 1 reported the attempt and its retry
        // (2); a ring now reports a play failure once. Each broken player is still let go.
        expect(onFailure.mock.calls.filter(([, context]) => context?.['alarmSound'] === 'play')).toHaveLength(1);
        expect(expoAudioCalls.filter((call) => call === 'remove')).toHaveLength(2);

        playFailsEverywhere.on = false;
        sound.play();
        await settle();

        expect(stubPlayers).toHaveLength(3);
        expect(stubPlayers.at(-1)?.playing).toBe(true);
    });

    it('reports a failing play once per ring, not once per attempt, and again for the next ring', async () => {
        const sound = createAlarmSound(7, onFailure);
        const playFailures = () => onFailure.mock.calls.filter(([, context]) => context?.['alarmSound'] === 'play');

        playFailsEverywhere.on = true;
        sound.play();
        await settle();

        // The first attempt and its one retry fail: one report for the ring.
        expect(playFailures()).toHaveLength(1);

        // A later return to the app tries again in the same ring and fails again: still the one report.
        sound.play();
        await settle();

        expect(playFailures()).toHaveLength(1);

        sound.stop();
        sound.play();
        await settle();

        expect(playFailures()).toHaveLength(2);
    });

    it('reports a seek refused on stop, with the stop operation, and does not throw', async () => {
        const sound = createAlarmSound(7, onFailure);

        sound.play();
        await settle();
        sound.stop();
        sound.play();
        await settle();

        const player = stubPlayers.at(0);

        if (player === undefined) {
            throw new Error('no player');
        }

        player.failSeek = true;
        sound.stop();
        await settle();

        expect(onFailure).toHaveBeenCalledTimes(1);
        expect(onFailure).toHaveBeenCalledWith(expect.any(Error), { alarmSound: 'stop' });
    });

    it('plays even when the audio mode was refused, and says so', async () => {
        modeGate.failNext = true;
        createAlarmSound(7, onFailure).play();
        await settle();

        expect(expoAudioCalls).toContain('play:loop=true');
        expect(onFailure).toHaveBeenCalledWith(expect.any(Error), { alarmSound: 'mode' });
    });

    it('a second play while the audio mode is still pending does not throw, and vibrates once', async () => {
        modeGate.held = true;
        const sound = createAlarmSound(7, onFailure);

        expect(() => {
            sound.play();
            sound.play();
        }).not.toThrow();
        expect(vibrate).toHaveBeenCalledTimes(1);

        await settle();

        // The mode is still held: no player exists and nothing played.
        expect(expoAudioCalls.filter((call) => call.startsWith('play'))).toEqual([]);

        modeGate.release();
        await settle();

        // One start, not two: a second prepare().then(start) would play twice.
        expect(expoAudioCalls.filter((call) => call.startsWith('play'))).toEqual(['play:loop=true']);
        expect(expoAudioCalls.filter((call) => call.startsWith('seekTo'))).toEqual(['seekTo:0']);
        expect(stubPlayers).toHaveLength(1);
        expect(stubPlayers.at(0)?.playing).toBe(true);
    });

    it('rings from a fresh player after a stop whose pause threw, and lets the broken one go', async () => {
        const sound = createAlarmSound(7, onFailure);

        sound.play();
        await settle();

        const player = stubPlayers.at(0);

        if (player === undefined) {
            throw new Error('no player');
        }

        player.failPause = true;

        expect(() => {
            sound.stop();
        }).not.toThrow();
        // The pause really threw: the stub left the player playing.
        expect(player.playing).toBe(true);
        expect(expoAudioCalls).toContain('remove');

        sound.play();
        await settle();

        expect(stubPlayers).toHaveLength(2);
        expect(stubPlayers[1]?.playing).toBe(true);
    });

    it('starts a new ring even when the device still reports the stopped player as playing (the ringing guard)', async () => {
        const sound = createAlarmSound(7, onFailure);

        sound.play();
        await settle();
        sound.stop();

        const player = stubPlayers.at(0);

        if (player === undefined) {
            throw new Error('no player');
        }

        // The device reports `playing` a moment late after a pause, so the new ring finds it still true.
        player.playing = true;
        expoAudioCalls.length = 0;
        sound.play();
        await settle();

        expect(expoAudioCalls).toContain('play:loop=true');
    });

    it('reports a refused play, a refused rewind and a refused pause, each with its operation', async () => {
        const sound = createAlarmSound(7, onFailure);

        sound.play();
        await settle();
        sound.stop();

        const player = stubPlayers.at(0);

        if (player === undefined) {
            throw new Error('no player');
        }

        player.failSeek = true;
        sound.play();
        await settle();

        expect(onFailure).toHaveBeenCalledWith(expect.any(Error), { alarmSound: 'seek' });

        player.failPause = true;
        sound.stop();

        expect(onFailure).toHaveBeenCalledWith(expect.any(Error), { alarmSound: 'stop' });

        playFailsEverywhere.on = true;
        sound.play();
        await settle();

        expect(onFailure).toHaveBeenCalledWith(expect.any(Error), { alarmSound: 'play' });
    });

    it('reports nothing on a clean ring', async () => {
        const sound = createAlarmSound(7, onFailure);

        sound.play();
        await settle();
        sound.stop();

        expect(onFailure).not.toHaveBeenCalled();
    });
});
