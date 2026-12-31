/**
 * Vitest stand-in for `expo-audio` under the native lane. The real module binds native code jsdom cannot load. The
 * stub writes every audio-mode call and every player call to ONE shared list, in order, so a test can assert that the
 * mode was set before the first `play` (the silent-switch rule).
 */

/** One call, written as `name` or `name:argument`, in the order the code made them. */
export const expoAudioCalls: string[] = [];

/** A player the stub made, so a test can read and change what the device would report. */
export interface StubPlayer {
    playing: boolean;
    loop: boolean;
    /** Make the next `play` throw, as a failing device would. */
    failPlay: boolean;
    /** Make `pause` throw, as a player the OS released would. */
    failPause: boolean;
    /** Make `seekTo` reject, as a player the OS released would. */
    failSeek: boolean;
    /** True once `play` has been called, so `settlePlaying` knows which players to flip. */
    playCalled: boolean;
    play(): void;
    pause(): void;
    seekTo(seconds: number): Promise<void>;
    remove(): void;
}

/** Every player made since the last reset. */
export const stubPlayers: StubPlayer[] = [];

/**
 * When true, `play` leaves `playing` false until `settlePlaying()`, as a device reports it a moment after the call.
 * Off by default, so existing rows read `playing` at once.
 */
export const playingLag = { on: false };

/** When true, every player's `play` throws, as a device whose audio is gone does. */
export const playFailsEverywhere = { on: false };

/** Make every player that has had `play` called report `playing`, as the device does a moment later. */
export function settlePlaying(): void {
    stubPlayers.forEach((player) => {
        if (player.playCalled) {
            player.playing = true;
        }
    });
}

/** What the mode promise does: settle by hand with `release()`, reject once with `failNext`, else resolve at once. */
export const modeGate: { held: boolean; failNext: boolean; release: () => void; pending: (() => void)[] } = {
    held: false,
    failNext: false,
    pending: [],
    release() {
        this.held = false;
        this.pending.splice(0).forEach((settle) => {
            settle();
        });
    },
};

/** Forget every call, player and hold. Call it in `beforeEach`. */
export function resetExpoAudio(): void {
    expoAudioCalls.length = 0;
    stubPlayers.length = 0;
    playingLag.on = false;
    playFailsEverywhere.on = false;
    modeGate.held = false;
    modeGate.failNext = false;
    modeGate.pending.length = 0;
}

export function setAudioModeAsync(mode: Record<string, unknown>): Promise<void> {
    expoAudioCalls.push(`setAudioMode:${JSON.stringify(mode)}`);

    if (modeGate.failNext) {
        modeGate.failNext = false;

        return Promise.reject(new Error('the audio mode was refused'));
    }

    if (!modeGate.held) {
        return Promise.resolve();
    }

    return new Promise((resolve) => {
        modeGate.pending.push(resolve);
    });
}

export function createAudioPlayer(source: unknown): StubPlayer {
    expoAudioCalls.push(`createPlayer:${JSON.stringify(source)}`);

    const player: StubPlayer = {
        playing: false,
        loop: false,
        failPlay: false,
        failPause: false,
        failSeek: false,
        playCalled: false,
        play() {
            expoAudioCalls.push(`play:loop=${String(player.loop)}`);

            if (player.failPlay || playFailsEverywhere.on) {
                throw new Error('the device refused to play');
            }

            player.playCalled = true;
            player.playing = !playingLag.on;
        },
        pause() {
            expoAudioCalls.push('pause');

            if (player.failPause) {
                throw new Error('the player was released');
            }

            player.playCalled = false;
            player.playing = false;
        },
        remove() {
            expoAudioCalls.push('remove');
        },
        seekTo(seconds) {
            expoAudioCalls.push(`seekTo:${String(seconds)}`);

            return player.failSeek ? Promise.reject(new Error('the seek was refused')) : Promise.resolve();
        },
    };

    stubPlayers.push(player);

    return player;
}
