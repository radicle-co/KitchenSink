/**
 * The native alarm sound against the `expo-audio` stub and a spy on `Vibration`. The silent-switch rule (AE8) is the
 * ORDER: the audio mode is set, with exactly the three SDK 57 fields, before the first `play`. The stub writes both to
 * one list, so a mutant that plays first fails here.
 */
import { Vibration } from 'react-native';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { expoAudioCalls, modeGate, resetExpoAudio, stubPlayers } from '../../../test-utils/expoAudioStub';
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

const vibrate = vi.spyOn(Vibration, 'vibrate');
const cancel = vi.spyOn(Vibration, 'cancel');

beforeEach(() => {
    resetExpoAudio();
    vibrate.mockClear();
    cancel.mockClear();
    os = 'android';
});

describe('createAlarmSound (native)', () => {
    it('does nothing until the first prime or play, and stop before then is safe', () => {
        const sound = createAlarmSound(7);

        sound.stop();

        expect(expoAudioCalls).toEqual([]);
        expect(cancel).toHaveBeenCalled();
    });

    it('prime sets the audio mode and nothing else, and only once across primes and plays', async () => {
        const sound = createAlarmSound(7);

        sound.prime();
        sound.prime();
        await settle();

        expect(expoAudioCalls).toEqual([MODE]);

        sound.play();
        await settle();

        expect(expoAudioCalls.filter((call) => call.startsWith('setAudioMode'))).toEqual([MODE]);
    });

    it('sets exactly the three fields, and never the deprecated Android one', async () => {
        createAlarmSound(7).prime();
        await settle();

        expect(expoAudioCalls[0]).not.toContain('interruptionModeAndroid');
        expect(JSON.parse(expoAudioCalls[0]?.slice('setAudioMode:'.length) ?? '{}')).toEqual({
            playsInSilentMode: true,
            interruptionMode: 'duckOthers',
            shouldPlayInBackground: false,
        });
    });

    it('sets the mode BEFORE the first play, then loads the source, rewinds and plays on loop', async () => {
        createAlarmSound(7).play();
        await settle();

        expect(expoAudioCalls).toEqual([MODE, 'createPlayer:7', 'seekTo:0', 'play:loop=true']);
    });

    it('starts vibrating at once, before the audio mode has resolved', () => {
        createAlarmSound(7).play();

        expect(vibrate).toHaveBeenCalledTimes(1);
        expect(expoAudioCalls).toEqual([MODE]);
    });

    it('vibrates even when play throws', async () => {
        const sound = createAlarmSound(7);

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
        createAlarmSound(7).play();
        os = 'ios';
        createAlarmSound(7).play();

        expect(vibrate.mock.calls).toEqual([
            [[0, 400, 800], true],
            [[0, 1200], true],
        ]);
    });

    it('a second play while playing does nothing', async () => {
        const sound = createAlarmSound(7);

        sound.play();
        await settle();
        sound.play();
        await settle();

        expect(expoAudioCalls.filter((call) => call.startsWith('play'))).toHaveLength(1);
        expect(vibrate).toHaveBeenCalledTimes(1);
    });

    it('replays a ringing player the OS stopped, without vibrating again', async () => {
        const sound = createAlarmSound(7);

        sound.play();
        await settle();
        const player = stubPlayers.at(0);

        if (player === undefined) {
            throw new Error('no player');
        }

        player.playing = false;
        sound.play();
        await settle();

        expect(expoAudioCalls.filter((call) => call.startsWith('play'))).toHaveLength(2);
        expect(vibrate).toHaveBeenCalledTimes(1);
    });

    it('stop cancels the vibration, pauses and rewinds the player', async () => {
        const sound = createAlarmSound(7);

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
        const sound = createAlarmSound(7);

        sound.play();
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
        const sound = createAlarmSound(7);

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
        const sound = createAlarmSound(7);

        sound.prime();
        await settle();
        sound.prime();
        await settle();

        expect(expoAudioCalls.filter((call) => call.startsWith('setAudioMode'))).toEqual([MODE, MODE]);

        sound.play();
        await settle();

        expect(expoAudioCalls).toContain('play:loop=true');
    });

    it('makes a fresh player after the first one failed to start, and drops the broken one', async () => {
        const sound = createAlarmSound(7);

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
        sound.stop();
        sound.play();
        await settle();

        expect(stubPlayers).toHaveLength(2);
        expect(expoAudioCalls).toContain('remove');
        expect(stubPlayers[1]?.playing).toBe(true);
    });

    it('a second play while the audio mode is still pending does not throw, and vibrates once', async () => {
        modeGate.held = true;
        const sound = createAlarmSound(7);

        expect(() => {
            sound.play();
            sound.play();
        }).not.toThrow();
        expect(vibrate).toHaveBeenCalledTimes(1);

        modeGate.release();
        await settle();

        expect(stubPlayers).toHaveLength(1);
        expect(stubPlayers.at(0)?.playing).toBe(true);
    });

    it('still plays again after a stop whose pause threw', async () => {
        const sound = createAlarmSound(7);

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

        player.failPause = false;
        sound.play();
        await settle();

        expect(expoAudioCalls.filter((call) => call.startsWith('play'))).toHaveLength(2);
    });
});
